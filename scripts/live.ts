import { smoke } from "./public";
void smoke(process.env.RUN_LIVE_TESTS, console.info).then((code) => {
  process.exitCode = code;
});
