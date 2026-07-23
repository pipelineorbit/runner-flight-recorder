# Contributing

Runner Flight Recorder requires Node.js 24 and npm.

```bash
npm ci
npm run format:write
npm run lint
npm run build
npm test
npm run package
git diff --exit-code -- dist/index.js
```

Keep collectors small and return structured warnings for unsupported data. Add fixture-based tests for operating-system command output, never fixtures containing real credentials, tokens, environment dumps, or application logs. Changes to `src/` must include the rebuilt `dist/index.js`.
