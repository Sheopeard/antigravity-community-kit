// 核对 pulse-depletion.js 的输出是否符合预期。运行：node pulse-depletion.test.mjs
import { estimateDepletion } from './pulse-depletion.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
const now = Date.UTC(2026, 11, 5, 12, 0, 0);
const hoursAgo = (h) => now - h * HOUR;
let failed = 0;
const check = (name, cond, detail) => {
  if (cond) { console.log('  ok   ' + name); return; }
  failed++;
  console.log('  FAIL ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : ''));
};
const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;

console.log('1. 稳定消耗：每小时掉 3.2%，剩 13%，2.8 天后重置');
{
  // 10 小时前 45% → 现在 13%，线性下降 3.2%/小时
  const samples = [45, 38, 31, 25, 19, 13].map((r, i) => ({ t: hoursAgo(10 - i * 2), r }));
  const e = estimateDepletion({ remainingPct: 13, resetInSec: 2.8 * 86400, samples, now });
  check('斜率约 -3.2%/时', near(e.slopePctPerHr, -3.2, 0.05), e.slopePctPerHr);
  check('约 4.06 小时后耗尽', near(e.depletion / HOUR, 13 / 3.2, 0.1), e.depletion / HOUR);
  check('重置前会见底（resetBound 为 false）', e.resetBound === false, e.resetBound);
  check('判定为 over', e.verdict === 'over', e.verdict);
  check('可信度高于 0.9', e.confidence > 0.9, e.confidence);
  check('安全节奏约 0.19%/时', near(e.needPctPerHr, 13 / (2.8 * 24), 0.005), e.needPctPerHr);
}

console.log('2. 零星使用：每周只掉 28%，剩 72%');
{
  const samples = [95, 93, 89, 85, 80, 77, 72].map((r, i) => ({ t: hoursAgo(144 - i * 24), r }));
  const e = estimateDepletion({ remainingPct: 72, resetInSec: 2.8 * 86400, samples, now });
  check('斜率为负（仍在缓慢下降）', e.slopePctPerHr < 0, e.slopePctPerHr);
  check('重置前用不完（resetBound 为 true）', e.resetBound === true, e.resetBound);
  check('判定为 under', e.verdict === 'under', e.verdict);
}

console.log('3. 刚重置：两小时内只掉了 0.4%');
{
  const samples = [{ t: hoursAgo(1), r: 100 }, { t: now, r: 99.6 }];
  const e = estimateDepletion({ remainingPct: 99.6, resetInSec: 2.8 * 86400, samples, now });
  check('斜率约 -0.4%/时', near(e.slopePctPerHr, -0.4, 0.01), e.slopePctPerHr);
  check('判定为 under', e.verdict === 'under', e.verdict);
  check('样本少，可信度低于 0.5', e.confidence < 0.5, e.confidence);
}

console.log('4. 无采样点');
{
  const e = estimateDepletion({ remainingPct: 86, resetInSec: 2.8 * 86400, samples: [], now });
  check('sampleN 为 0', e.sampleN === 0, e.sampleN);
  check('不给斜率也不给耗尽时间', e.slopePctPerHr === null && e.depletion === null, e);
  check('仍给出安全节奏', near(e.needPctPerHr, 86 / (2.8 * 24), 0.01), e.needPctPerHr);
  check('判定为 flat（数据不足）', e.verdict === 'flat', e.verdict);
}

console.log('5. 采样点顺序被打乱，结果应与正序一致');
{
  const asc = [45, 38, 31, 25, 19, 13].map((r, i) => ({ t: hoursAgo(10 - i * 2), r }));
  const desc = asc.slice().reverse();
  const shuffled = [asc[2], asc[5], asc[0], asc[4], asc[1], asc[3]];
  const a = estimateDepletion({ remainingPct: 13, resetInSec: 2.8 * 86400, samples: asc, now });
  const d = estimateDepletion({ remainingPct: 13, resetInSec: 2.8 * 86400, samples: desc, now });
  const s = estimateDepletion({ remainingPct: 13, resetInSec: 2.8 * 86400, samples: shuffled, now });
  check('倒序与正序斜率一致', near(a.slopePctPerHr, d.slopePctPerHr, 1e-9), [a.slopePctPerHr, d.slopePctPerHr]);
  check('乱序与正序斜率一致', near(a.slopePctPerHr, s.slopePctPerHr, 1e-9), [a.slopePctPerHr, s.slopePctPerHr]);
}

console.log('6. 有实时速率时以实时速率为准');
{
  // 历史显示很平稳，但此刻正在高速消耗
  const samples = [98, 97, 96].map((r, i) => ({ t: hoursAgo(4 - i * 2), r }));
  const e = estimateDepletion({ remainingPct: 96, resetInSec: 2.8 * 86400, samples, livePctPerHr: 12, now });
  check('判定为 over', e.verdict === 'over', e.verdict);
  const calm = estimateDepletion({ remainingPct: 96, resetInSec: 2.8 * 86400, samples, livePctPerHr: 0.5, now });
  check('速率很低时判定为 ok', calm.verdict === 'ok', calm.verdict);
}

console.log('7. 异常输入不抛错');
{
  const cases = [
    { remainingPct: null, resetInSec: 100, samples: [] },
    { remainingPct: NaN, resetInSec: null, samples: [{ t: 'x', r: 'y' }] },
    { remainingPct: 50, resetInSec: undefined, samples: null },
    { remainingPct: 50, resetInSec: 100, samples: [{ t: -1, r: 10 }, null, { t: now, r: NaN }] },
  ];
  for (const c of cases) {
    let threw = false, e = null;
    try { e = estimateDepletion(c); } catch (_) { threw = true; }
    check('不抛错：' + JSON.stringify(c).slice(0, 60), !threw && e && typeof e === 'object', e);
  }
}

console.log(failed ? '\n' + failed + ' 项失败' : '\n全部通过');
process.exit(failed ? 1 : 0);
