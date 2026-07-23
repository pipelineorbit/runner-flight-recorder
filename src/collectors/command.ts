import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function command(
  executable: string,
  args: string[],
  timeout = 5000,
): Promise<string> {
  const { stdout } = await execFileAsync(executable, args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      LANG: "C",
      LC_ALL: "C",
    },
  });
  return stdout;
}

export async function powershell(script: string): Promise<string> {
  const executable = process.platform === "win32" ? "powershell.exe" : "pwsh";
  return command(executable, [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    script,
  ]);
}
