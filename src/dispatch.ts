import * as core from "@actions/core";
import { runMain } from "./main.js";
import { runPost } from "./post.js";
import { stateKeys } from "./main.js";

export function isPostAction(
  getState: (name: string) => string = core.getState,
): boolean {
  return Boolean(getState(stateKeys.directory));
}

export async function dispatch(): Promise<void> {
  if (isPostAction()) await runPost();
  else await runMain();
}
