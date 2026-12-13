"""Isolated, CPU-only multilingual MiniLM inference. Inputs arrive over stdin only."""

import json
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


@lru_cache(maxsize=2)
def load_model(home, max_length=96):
    tokenizer = Tokenizer.from_file(str(home / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=max_length)
    tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(home / "model_quantized.onnx"), options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def encode(home, texts):
    tokenizer, session = load_model(home)
    vectors = np.empty((len(texts), 384), dtype="<f4")
    # Similar lengths keep the amount of padding (and CPU work) small.
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    for start in range(0, len(order), 24):
        indices = order[start : start + 24]
        tokens = tokenizer.encode_batch([texts[i] for i in indices])
        ids = np.array([t.ids for t in tokens], dtype=np.int64)
        mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
        (hidden,) = session.run(
            None,
            {
                "input_ids": ids,
                "attention_mask": mask,
                "token_type_ids": np.zeros_like(ids),
            },
        )
        pooled = (hidden * mask[:, :, None].astype(np.float32)).sum(1)
        vectors[indices] = pooled / np.maximum(
            np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12
        )
    if not np.isfinite(vectors).all():
        raise ValueError("Invalid embeddings")
    return vectors


def rerank(home, query, texts):
    tokenizer, session = load_model(home / "rank", 128)
    logits = np.empty(len(texts), dtype="<f4")
    for start in range(0, len(texts), 8):
        batch = tokenizer.encode_batch([(query, t) for t in texts[start : start + 8]])
        ids = np.array([t.ids for t in batch], dtype=np.int64)
        mask = np.array([t.attention_mask for t in batch], dtype=np.int64)
        logits[start : start + len(batch)] = session.run(
            None, {"input_ids": ids, "attention_mask": mask}
        )[0].ravel()
    return logits


if __name__ == "__main__":
    home = Path(sys.argv[1])
    for line in sys.stdin.buffer:
        request = json.loads(line)
        result = (
            encode(home, request)
            if isinstance(request, list)
            else rerank(home, request["query"], request["texts"])
        )
        sys.stdout.buffer.write(result.tobytes())
        sys.stdout.buffer.flush()
