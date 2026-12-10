// pulse-depletion.js · 额度续航预估
// 由 pulse-redesign/v4/index.html 机械抽取，无外部依赖，浏览器与 Node 均可直接 import。
//
// 用法：
//   import { estimateDepletion } from './pulse-depletion.js';
//   const est = estimateDepletion({ remainingPct, resetInSec, samples, livePctPerHr, now });
//
// 输入：
//   remainingPct   额度窗口当前剩余百分比（0–100）
//   resetInSec     距重置还有多少秒（没有重置时间传 null）
//   samples        历史采样点 [{ t: 毫秒时间戳, r: 当时的剩余百分比 }]，顺序任意，可为空
//   livePctPerHr   当前实时消耗速率（%/小时），没有传 undefined
//   now            当前时间戳（毫秒），省略取 Date.now()
//
// 输出（拿不到时为 null / 0，不会抛错）：
//   sampleN        参与拟合的有效采样点数
//   slopePctPerHr  每小时变化量，负数表示在消耗
//   confidence     趋势可信度 0–1
//   depletion      按趋势推算，距耗尽还有多少毫秒
//   resetAt        重置时刻（时间戳）
//   resetBound     true 表示按当前节奏在重置前用不完
//   needPctPerHr   要撑到重置，每小时最多能消耗多少
//   verdict        'over' 重置前见底 | 'ok' / 'onpace' 节奏安全 | 'under' 余量富足 | 'flat' 数据不足

const HOUR = 3600e3;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function estimateDepletion({ remainingPct, resetInSec, samples, livePctPerHr, now }) {
  const at = Number.isFinite(now) ? now : Date.now();
  const out = { slopePctPerHr: null, needPctPerHr: null, depletion: null, resetAt: null, resetBound: false, confidence: 0, verdict: 'flat', sampleN: 0 };
  if (!Number.isFinite(remainingPct)) return out;

  // 取最早与最晚的采样时刻；只接受「时间戳 > 0 且剩余值有限」的样本
  const total = (samples || []).length;
  let minT = Infinity, maxT = -Infinity;
  for (let i = 0; i < total; i++) {
    const s = samples[i]; if (!s) continue;
    const t = Number(s.t), r = Number(s.r);
    if (!(Number.isFinite(t) && t > 0 && Number.isFinite(r))) continue;
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
  }
  // 换算成「距最早样本的小时数」并按时间升序插入（没有有效样本时跳过拟合）
  const xs = [], ys = [];
  if (Number.isFinite(minT)) {
    for (let i = 0; i < total; i++) {
      const s = samples[i]; if (!s) continue;
      const t = Number(s.t), r = Number(s.r);
      if (!(Number.isFinite(t) && t > 0 && Number.isFinite(r))) continue;
      const x = (t - minT) / HOUR;
      let k = xs.length;
      for (let j = 0; j < xs.length; j++) { if (xs[j] > x) { k = j; break; } }
      xs.splice(k, 0, x);
      ys.splice(k, 0, r);
    }
  }
  const n = xs.length;
  out.sampleN = n;
  let slope = null;
  if (n >= 2) {
    // 最小二乘拟合剩余百分比对时间的斜率
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
    const mx = sx / n, my = sy / n;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { const q = xs[i] - mx; num += q * (ys[i] - my); den += q * q; }
    if (den > 0) {
      slope = num / den;
      // 样本越多、时间跨度越宽越可信
      out.confidence = (n >= 4 ? 1 : n === 3 ? 0.7 : 0.4) * (1 - 0.5 / (1 + den));
      // 按趋势外推到「现在」，与实际读数偏差越大越不可信
      const ysPred = my + slope * ((at - minT) / HOUR - mx);
      out.confidence *= clamp01(1 - Math.abs(ysPred - remainingPct) / 25);
      if (Math.abs(slope) < 0.05) slope = 0;
    }
  }
  out.slopePctPerHr = slope;
  out.resetAt = Number.isFinite(resetInSec) ? at + resetInSec * 1000 : null;
  if (Number.isFinite(resetInSec) && resetInSec > 0) out.needPctPerHr = remainingPct / (resetInSec / 3600);
  if (slope != null && slope < -0.01) {
    out.depletion = remainingPct / -slope * HOUR;
    if (out.resetAt && at + out.depletion > out.resetAt) out.resetBound = true;
  }
  // 有实时速率就以实时速率为准，否则用历史趋势
  if (Number.isFinite(livePctPerHr) && livePctPerHr > 0.02) {
    out.verdict = livePctPerHr > (out.needPctPerHr || Infinity) * 1.15 ? 'over' : 'ok';
  } else if (slope != null && Number.isFinite(out.needPctPerHr)) {
    const tr = -slope;
    out.verdict = tr > out.needPctPerHr * 1.15 ? 'over' : tr < out.needPctPerHr * 0.85 ? 'under' : 'onpace';
  }
  return out;
}
