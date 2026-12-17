# gulp-upload

Upload a local coding-agent session to [Gulp](https://gulp.gradientdescent.wiki/) and print a share link.

Supports Claude Code, Codex and OpenCode. No Python needed.

```sh
npx -y --package=https://gulp.gradientdescent.wiki/agent/gulp-upload-1.0.0.tgz gulp-upload --endpoint https://gulp.gradientdescent.wiki
```

The helper finds the newest session for the current agent, sums tokens locally, reads prompt text, and posts token totals, per-prompt counts and prompt text. Tool output, assistant replies and file attachments stay local.

Options: `--provider auto|claude-code|codex|opencode`, `--path`, `--session`, `--endpoint`, `--cache-factor`, `--dry-run`.
