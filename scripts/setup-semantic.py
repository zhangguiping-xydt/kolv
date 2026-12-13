"""Explicit installation of Kolv's optional CPU encoder outside the vault."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import urllib.request
import venv

REV = "2c4055b12046f11709e9df2c122e59ffbdc2f900"
BASE = f"https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/{REV}/"
FILES = {
    "tokenizer.json": "b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441",
    "onnx/model_quantized.onnx": "66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc",
}


RANK_BASE = "https://huggingface.co/onnx-community/bge-reranker-v2-m3-ONNX/resolve/6f5ff65298512715a1e669753bc754d2bc8f367b/"
RANK_FILES = {
    "tokenizer.json": "8bf8afbfd11306bd872018c53bfdf2e160a56f8edbcf49933324404791c148d3",
    "onnx/model_quantized.onnx": "912fc1215c2dbff6499700534bd8d31253af01573861abbfc43afd1fab6cce5d",
}


def digest_of(file):
    with file.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def install_weights(home, base, files):
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    for file, digest in files.items():
        target = home / Path(file).name
        if target.is_file() and digest_of(target) == digest:
            continue
        with tempfile.TemporaryDirectory(dir=home) as d:
            part = Path(d) / "download"
            with urllib.request.urlopen(base + file, timeout=120) as src, part.open(
                "wb"
            ) as dst:
                shutil.copyfileobj(src, dst)
            if digest_of(part) != digest:
                raise ValueError(f"Unexpected hash for {file}")
            part.replace(target)


def install():
    parser = argparse.ArgumentParser()
    parser.add_argument("--rerank", action="store_true")
    home = Path(os.environ.get("KOLV_MODEL_HOME") or Path.home() / ".kolv" / "minilm")
    if not home.is_absolute():
        raise ValueError("KOLV_MODEL_HOME must be absolute")
    args = parser.parse_args()
    install_weights(home, BASE, FILES)
    if args.rerank:
        install_weights(home / "rank", RANK_BASE, RANK_FILES)
    venv.create(home / "env", with_pip=True)
    python = home / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    subprocess.run(
        [
            python,
            "-I",
            "-m",
            "pip",
            "install",
            "--only-binary=:all:",
            "onnxruntime==1.22.1",
            "tokenizers==0.21.4",
            "numpy==2.2.6",
        ],
        check=True,
    )
    print("Encoder installed in", home)


if __name__ == "__main__":
    install()
