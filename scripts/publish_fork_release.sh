#!/usr/bin/env bash
set -euo pipefail

git fetch --no-tags origin refs/heads/main
[[ "$(git rev-parse FETCH_HEAD)" == "$(git rev-parse HEAD)" ]] || {
    echo "::error::main changed during validation; the next run will validate the new head."
    exit 1
}

[[ "$UPSTREAM_TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && "$FORK_TAG" == "$UPSTREAM_TAG-proxy.1" ]]
git fetch --no-tags "https://github.com/$UPSTREAM.git" "refs/tags/$UPSTREAM_TAG"
[[ "$(git rev-parse 'FETCH_HEAD^{commit}')" == "$UPSTREAM_COMMIT" ]]
release_commit=$(python scripts/release_sync.py prepare "$UPSTREAM_TAG" "$UPSTREAM_COMMIT")
[[ "$release_commit" == "$VERIFIED_COMMIT" ]] || {
    echo "::error::The release commit differs from the tested commit."
    exit 1
}

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

ref="refs/tags/$FORK_TAG"
remote_tag=$(git ls-remote origin "$ref" | cut -f1)
if [[ -n "$remote_tag" ]]; then
    # A retry can resume after main and the tag were pushed by an earlier run.
    git fetch --no-tags origin "$ref"
    git merge-base --is-ancestor "$release_commit" HEAD
    [[ "$(git rev-parse 'FETCH_HEAD^{commit}')" == "$release_commit" ]]
fi

output="$RUNNER_TEMP/release"
zip="antigravity-community-kit-$FORK_TAG.zip"
batch="AI-Proxy-Sync.bat"
digest=$(python scripts/release_sync.py package "$release_commit" "$FORK_TAG" "$output")
[[ "$digest" == "$VERIFIED_SHA256" ]] || {
    echo "::error::The rebuilt archive differs from the tested archive."
    exit 1
}
batch_digest=$(sha256sum "$output/$batch" | cut -d' ' -f1)

git checkout --force --detach "$release_commit"
if [[ -z "$remote_tag" ]]; then
    git tag "$FORK_TAG" "$release_commit"
    gh auth setup-git --hostname github.com
    git push --atomic origin HEAD:refs/heads/main "$ref"
fi

release_id() {
    gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
        --jq ".[] | select(.tag_name == \"$FORK_TAG\") | .id"
}

id=$(release_id)
if [[ -z "$id" ]]; then
    notes="$output/notes.md"
    {
        printf '同步上游 %s。发布前已验证双窗口额度环、Gemini Pulse 和模拟 Antigravity 环境中的代理注入与恢复。\n\n' "$UPSTREAM_TAG"
        printf 'SHA-256\n\n- %s %s\n- %s %s\n' "$zip" "$digest" "$batch" "$batch_digest"
    } > "$notes"
    gh release create "$FORK_TAG" --repo "$GITHUB_REPOSITORY" --verify-tag --draft \
        --title "$FORK_TAG · 上游 $UPSTREAM_TAG 与双窗口额度环" --notes-file "$notes"
    id=$(release_id)
fi
[[ "$id" =~ ^[0-9]+$ ]]
endpoint="repos/$GITHUB_REPOSITORY/releases/$id"

verify_asset() {
    local name="$1" expected="$2" metadata found
    metadata=$(gh api "$endpoint")
    found=$(jq -r --arg name "$name" '.assets[] | select(.name == $name) | .digest // ""' <<<"$metadata")
    if [[ -z "$found" && "$(jq -r .draft <<<"$metadata")" == 'true' ]]; then
        gh release upload "$FORK_TAG" "$output/$name" --repo "$GITHUB_REPOSITORY"
        metadata=$(gh api "$endpoint")
        found=$(jq -r --arg name "$name" '.assets[] | select(.name == $name) | .digest // ""' <<<"$metadata")
    fi
    [[ "$found" == "sha256:$expected" ]] || {
        echo "::error::The GitHub digest for $name does not match the package."
        return 1
    }
}

verify_asset "$zip" "$digest"
verify_asset "$batch" "$batch_digest"
draft=$(gh api "$endpoint" --jq .draft)
if [[ "$draft" == 'true' ]]; then
    gh release edit "$FORK_TAG" --repo "$GITHUB_REPOSITORY" --draft=false --latest
fi
[[ "$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/$FORK_TAG" --jq .draft)" == 'false' ]]

python scripts/release_sync.py manifest "$UPSTREAM_TAG" "$UPSTREAM_COMMIT" "$FORK_TAG" "$digest"
git add -- fork-version.json
git commit -m "Publish verified update manifest for $FORK_TAG"
gh auth setup-git --hostname github.com
git push origin HEAD:refs/heads/main
printf 'Published [%s](https://github.com/%s/releases/tag/%s) and updated the client manifest.\n' \
    "$FORK_TAG" "$GITHUB_REPOSITORY" "$FORK_TAG" >> "$GITHUB_STEP_SUMMARY"
