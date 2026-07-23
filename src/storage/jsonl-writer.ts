import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export class JsonlWriter {
  private pending: Promise<void> = Promise.resolve();

  constructor(readonly path: string) {}

  async initialize(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, "", { flag: "a", encoding: "utf8" });
  }

  append(value: unknown): Promise<void> {
    const line = `${JSON.stringify(value)}\n`;
    this.pending = this.pending.then(() => appendFile(this.path, line, "utf8"));
    return this.pending;
  }

  flush(): Promise<void> {
    return this.pending;
  }
}

export async function readJsonl<T>(path: string): Promise<T[]> {
  const text = await readFile(path, "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    },
  );
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}
