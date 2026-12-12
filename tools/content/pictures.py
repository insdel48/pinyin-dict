from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from urllib.parse import quote
from pathlib import Path
import json, subprocess
from PIL import Image
from build import HERE, PUBLIC

REV = '1ffb34c752ecf5d402f04cfb4b392c77f57c54bc'
def convert(path):
    target = PUBLIC/'pics'/(Path(path).stem.removesuffix('_3d')+'.webp')
    if target.exists():
        return
    url = f'https://raw.githubusercontent.com/microsoft/fluentui-emoji/{REV}/{quote(path)}'
    data = subprocess.check_output(['curl','-fsSL','--max-time','30',url])
    im = Image.open(BytesIO(data)).convert('RGBA').resize((192,192),Image.Resampling.LANCZOS)
    for quality in range(92,0,-4):
        buf = BytesIO()
        im.save(buf,'WEBP',quality=quality,method=6)
        if buf.tell() <= 14000:
            target.write_bytes(buf.getvalue())
            return
    raise ValueError(path)

if __name__ == '__main__':
    (PUBLIC/'pics').mkdir(exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        jobs = {p:pool.submit(convert,p) for p in set(json.loads((HERE/'pictures.json').read_text()).values())}
        for path,job in jobs.items():
            if job.exception():
                print(path,job.exception())
