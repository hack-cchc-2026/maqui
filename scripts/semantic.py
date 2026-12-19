"""Offline MiniLM encoder. Read one bounded JSON batch on stdin and return normalized vectors."""
import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def main():
    texts = json.load(sys.stdin)
    if not 1 <= len(texts) <= 17 or not all(isinstance(t, str) and len(t) <= 640 for t in texts):
        raise ValueError("Invalid input")
    root = Path(sys.argv[1])
    tok = Tokenizer.from_file(str(root / 'tokenizer.json'))
    tok.enable_truncation(max_length=128)
    tok.enable_padding(pad_id=1, pad_token='<pad>')
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(root / 'model_quantized.onnx'), options, providers=['CPUExecutionProvider'])
    encoded = tok.encode_batch(texts)
    inputs = {
        'input_ids': np.array([e.ids for e in encoded], dtype=np.int64),
        'attention_mask': np.array([e.attention_mask for e in encoded], dtype=np.int64),
        'token_type_ids': np.array([e.type_ids for e in encoded], dtype=np.int64),
    }
    hidden = session.run(None, {p.name: inputs[p.name] for p in session.get_inputs()})[0]
    mask = inputs['attention_mask'][:, :, None]
    vec = (hidden * mask).sum(axis=1) / np.maximum(1, mask.sum(axis=1))
    vec /= np.maximum(1e-12, np.linalg.norm(vec, axis=1, keepdims=True))
    sys.stdout.buffer.write(vec.astype('<f4').tobytes())


if __name__ == '__main__':
    main()
