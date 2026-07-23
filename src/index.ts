import * as core from "@actions/core";
import { dispatch } from "./dispatch.js";

try {
  await dispatch();
} catch (error) {
  core.setFailed(error instanceof Error ? error.message : String(error));
}
