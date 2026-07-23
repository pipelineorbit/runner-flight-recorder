# Runner Flight Recorder

Runner Flight Recorder is a Node.js 24 GitHub Action that continuously records runner health while later workflow steps execute. It uses GitHub Actions' native background-step lifecycle—never detached processes—and uploads a structured artifact from its post-action even when a workload step fails.

> [!IMPORTANT]
> A continuously running monitor **must be stopped explicitly**:
>
> ```yaml
> - name: Stop runner diagnostics
>   cancel: runner-diagnostics
> ```
>
> GitHub waits for active background steps before post-job cleanup. Without `cancel`, the job cannot reach the post-action that uploads the artifact.

## Quick start

```yaml
steps:
  - uses: actions/checkout@v6

  - name: Start runner diagnostics
    id: runner-diagnostics
    uses: wechuli/runner-flight-recorder@v1
    background: true
    with:
      interval-seconds: 15
      collectors: system,cpu,memory,disk,network,processes

  - name: Run workload
    run: ./run-workload.sh

  - name: Stop runner diagnostics
    cancel: runner-diagnostics
```

To record only CPU and memory, use `collectors: cpu,memory`.

The action targets GitHub-hosted and self-hosted Linux, macOS, and Windows runners. Node APIs provide portable system, CPU, memory, and interface identity. Narrow platform commands provide filesystem, routing, counter, and process details. Missing commands or unsupported fields produce warnings in the snapshot rather than failing by default.

## Inputs

| Input                          | Default                            | Description                                                                                               |
| ------------------------------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `collectors`                   | all six                            | Comma-separated `system`, `cpu`, `memory`, `disk`, `network`, `processes`. Unknown names fail validation. |
| `interval-seconds`             | `15`                               | Snapshot interval, 5–3600 seconds.                                                                        |
| `artifact-name`                | `runner-flight-recorder-<job/run>` | Uploaded artifact name.                                                                                   |
| `retention-days`               | repository default                 | Optional 1–90 day retention.                                                                              |
| `output-directory`             | runner temporary directory         | Parent of a unique session directory.                                                                     |
| `webhook-url`                  | disabled                           | HTTPS incremental-delivery endpoint. HTTP is accepted only for localhost tests.                           |
| `webhook-interval-seconds`     | `60`                               | Delivery interval, 5–86400 seconds.                                                                       |
| `webhook-token`                | empty                              | Optional bearer authentication token; immediately registered as a masked secret.                          |
| `webhook-headers`              | `{}`                               | JSON string-to-string headers. Values are treated as secrets and never logged.                            |
| `webhook-timeout-seconds`      | `10`                               | Request timeout, 1–300 seconds.                                                                           |
| `webhook-max-retries`          | `3`                                | Retries after the first request, 0–10.                                                                    |
| `include-process-command-line` | `false`                            | Opt in to sanitized process arguments.                                                                    |
| `include-active-connections`   | `false`                            | Opt in to active connection metadata.                                                                     |
| `fail-on-collector-error`      | `false`                            | Stop monitoring after a partial collector failure.                                                        |
| `fail-on-webhook-error`        | `false`                            | Fail after webhook retries are exhausted.                                                                 |
| `verbose`                      | `false`                            | Log snapshot timing; raw payloads and credentials are never logged.                                       |

## Artifact schema

Every artifact contains:

```text
manifest.json
snapshots.jsonl
events.jsonl
summary.json
```

All records use schema version `1.0`. `manifest.json` identifies the session, workflow, runtime, enabled collectors, and sanitized configuration. `snapshots.jsonl` contains one atomic JSON object per sample with independent collector data and errors. `events.jsonl` records lifecycle, warnings, webhook attempts, shutdown, and artifact activity. `summary.json` includes counts, duration, graceful-shutdown status, CPU min/max/average, memory extrema, lowest free disk space by mount, and peak process count. Byte fields remain numeric bytes.

### Platform availability

| Data                      | Linux             | macOS               | Windows                       |
| ------------------------- | ----------------- | ------------------- | ----------------------------- |
| System/CPU/memory basics  | Yes               | Yes                 | Yes                           |
| Swap                      | `/proc/meminfo`   | `sysctl`            | Warning/unavailable           |
| Filesystems               | `df`              | `df`                | CIM logical disks             |
| Inodes                    | `df -i`           | `df -i`             | Warning/unavailable           |
| Disk I/O                  | `/proc/diskstats` | Warning/unavailable | Warning/unavailable           |
| Interface packet counters | `/proc/net/dev`   | Warning/unavailable | Warning/unavailable           |
| Processes                 | `ps`              | `ps`                | CIM (some fields unavailable) |

## Incremental webhook recovery

Webhook delivery preserves records captured before a hard self-hosted runner failure. It is asynchronous relative to local sampling, does not overlap requests, keeps all local records, limits batches to 100 records and approximately 512 KiB, times out requests, and uses bounded exponential backoff with jitter. Acknowledged sequence ranges are excluded from later batches; retries are at-least-once, so receivers must deduplicate by `sessionId`, record type, and sequence.

```yaml
with:
  webhook-url: https://diagnostics.example.com/v1/runner-snapshots
  webhook-token: ${{ secrets.DIAGNOSTICS_TOKEN }}
  webhook-headers: '{"X-Tenant":"ci"}'
  webhook-interval-seconds: 60
```

Request shape:

```json
{
  "schemaVersion": "1.0",
  "sessionId": "uuid",
  "workflow": { "repository": "owner/repo", "runId": "123" },
  "sentAt": "2026-07-23T08:30:00.000Z",
  "sequenceRange": {
    "snapshots": { "first": 1, "last": 10 },
    "events": { "first": 1, "last": 3 }
  },
  "snapshots": [],
  "events": []
}
```

Return any 2xx status only after persisting the batch. The action retries 408, 429, 5xx, network failures, and timeouts. Other 4xx responses are permanent failures. Set `NODE_USE_ENV_PROXY=1` in the job environment when a Node 24 runner must use standard `HTTP_PROXY`, `HTTPS_PROXY`, and `NO_PROXY` settings.

## Privacy and security

The action never enumerates environment variables, reads application files, or collects application logs. It never stores webhook credentials. URLs have embedded credentials removed and sensitive query keys redacted. Names matching token, secret, password/passwd, authorization, cookie, private key, and client secret are redacted.

Process command lines are disabled by default because arguments can contain secrets that no general sanitizer can guarantee to detect. Active connections are also disabled because endpoints can reveal private infrastructure. Enable either only after reviewing the privacy implications for the workload. Proxy output records presence only, never proxy URLs or credentials.

## Shutdown and failure behavior

`cancel: runner-diagnostics` causes GitHub to signal the background action. The action stops scheduling samples, lets its current append finish, records the signal and stop event, flushes pending webhook work, writes the summary, and exits. `runs.post` uses `always()` to finalize and upload the directory after failed workload steps. Artifact upload failure fails the post-action.

A hard machine loss cannot run JavaScript cleanup or upload a local artifact. Configure periodic webhooks when pre-failure recovery is required. Delivery is not instantaneous, so records created since the last acknowledged batch can still be lost.

The artifact client and background/cancel syntax are supported on GitHub.com. GitHub Enterprise Server support is not claimed because availability depends on the GHES version and artifact service.

## Troubleshooting

- **Job waits forever:** ensure the start step has an `id`, `background: true`, and a matching `cancel: <id>` step.
- **Collector warnings:** inspect `events.jsonl`; optional platform fields degrade gracefully.
- **No artifact after machine loss:** post-actions cannot run on a dead runner; use a webhook.
- **Webhook 4xx:** verify the endpoint contract and secret-backed headers. Raw response bodies are intentionally not logged.
- **Post-action upload fails:** confirm the runner can reach GitHub's artifact service.

## Development and packaging

```bash
npm ci
npm run format:write
npm run lint
npm run build
npm test
npm run package
npm run verify-package
```

`esbuild` bundles `src/index.ts` and runtime dependencies into the checked-in `dist/index.js` targeting Node 24. Consumers do not run `npm install`. CI fails when rebuilding changes the committed bundle.

For releases, run the complete validation, commit `dist/index.js`, create an immutable `v1.x.x` tag, and move the documented `v1` major tag to that release. Do not publish a tag whose bundle differs from its TypeScript source.

See [`examples/basic.yml`](examples/basic.yml) for a complete workflow and [`CONTRIBUTING.md`](CONTRIBUTING.md) for contribution guidance.

## License

MIT
