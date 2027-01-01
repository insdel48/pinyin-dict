"""用一个本机 Qwen3-ASR 实例分批听写，逐条保存原始结果。"""
from pathlib import Path
import json, sys, time
import numpy as np
from scipy.signal import resample_poly
from mlx_audio.stt.utils import load_model
from mlx_audio.lm.sample_utils import make_sampler
from data import rows
sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
from tools.voice.make import accepted

folder=Path(sys.argv[1])
records=rows()
ids=json.loads(Path(sys.argv[2]).read_text()) if len(sys.argv)>2 else list(range(len(records)))
log=folder/'heard.jsonl'
done={json.loads(s)[0] for s in log.read_text().splitlines()} if log.exists() else set()
todo=[i for i in ids if i not in done]
model=load_model('mlx-community/Qwen3-ASR-1.7B-8bit')
start=time.time()
errors=0
with log.open('a') as f:
    for off in range(0,len(todo),256):
        group=todo[off:off+256]
        def path(i):return folder/f'{i}.f32'
        while not all(path(i).exists() for i in group):
            time.sleep(1)
        group.sort(key=lambda i:path(i).stat().st_size)
        for j in range(0,len(group),32):
            batch=group[j:j+32]
            chunks=[(resample_poly(np.fromfile(path(i),'<f4'),2,3),0) for i in batch]
            heard=model._generate_chunks_batched(chunks,max_tokens=70,sampler=make_sampler(temp=0),logits_processors=None,language='Chinese',system_prompt=None,batch_size=32,verbose=False)[0]
            for i,h in zip(batch,heard):
                key,text,py=records[i]
                ok=accepted(text,py,h)
                errors+=int(not ok)
                print(json.dumps([i,ok,key,text,h],ensure_ascii=False),file=f)
            f.flush()
            print(off+j+len(batch),errors,round(time.time()-start,1),flush=True)
