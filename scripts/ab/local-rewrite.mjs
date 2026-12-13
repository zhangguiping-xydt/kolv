import fs from "node:fs";
import { getLlama, LlamaCompletion, LlamaText, SpecialTokensText } from "node-llama-cpp";
const llama = await getLlama({ gpu: false, build: "never", skipDownload: true, logLevel: "error" });
const model = await llama.loadModel({ modelPath: "./Qwen3-1.7B-Q8_0.gguf" });
const ctx = await model.createContext({ contextSize: 1600, threads: 5 });
const seq = ctx.getSequence();
const llm = new LlamaCompletion({ contextSequence: seq });
const rows = JSON.parse(fs.readFileSync(process.argv[2]));
const system =
  "You help search source code of public Python and JavaScript libraries. Given a package and a Chinese user question, predict the most likely library function identifier and an English docstring. Use a class-qualified method name when possible. Reply in one line only with the format: identifier | brief English summary. No markdown or code. /no_think";
for (const [id, { task, repo }] of Object.entries(rows)) {
  const t = performance.now();
  const prompt = LlamaText(
    new SpecialTokensText("<|im_start|>system\n"),
    system,
    new SpecialTokensText("<|im_end|>\n<|im_start|>user\n"),
    repo + "\n" + task,
    new SpecialTokensText("<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"),
  );
  const response = await llm.generateCompletion(prompt, {
    temperature: 0,
    maxTokens: 42,
    customStopTriggers: ["\n"],
  });
  console.log(JSON.stringify({ id, repo, response, ms: performance.now() - t }));
}
await llama.dispose();
