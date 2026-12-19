#!/usr/bin/env node
/** The `gram-convert` executable: `main` with the process's arguments and streams. */
import { main } from './main.js';

const code = await main(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
});
// `exitCode` rather than `process.exit`: stdout to a pipe is asynchronous on macOS.
process.exitCode = code;
