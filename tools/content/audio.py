"""Run once on the original SWAC files. Keep a private copy for lossless rebuilds."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from shutil import copy2
import subprocess
import numpy as np
from build import HERE, AUDIO, tones

original = HERE / '.work/original'

def encode(key):
    src = original / (key+'.mp3')
    if not src.exists():
        print('缺录音', key)
        return
    raw = ['-f','f32le','-ar','24000','-ac','1']
    ff = ['ffmpeg','-loglevel','error','-nostdin']
    data = subprocess.check_output(ff+['-i',str(src)]+raw+['-'])
    x = np.frombuffer(data,dtype='<f4')
    frame = 120
    rms = np.sqrt(np.mean(x[:len(x)//frame*frame].reshape(-1,frame)**2,axis=1))
    active = np.flatnonzero(rms > max(rms.max()*.012, .0007))
    start = max(0,active[0]-16)*frame
    stop = (active[-1]+21)*frame
    sample = x[start:stop]
    if len(sample)<6000:
        raise ValueError(key)
    # Pad for the 400ms loudness measurement, then trim the measurement pad.
    filters = f'apad=pad_dur=0.4,loudnorm=I=-18:TP=-2:LRA=7,aresample=24000,atrim=end_sample={len(sample)}'
    temp = HERE/'.work'/(key+'.mp3')
    subprocess.run(ff+raw+['-i','-','-af',filters,'-b:a','48k','-y',str(temp)],
                   input=sample.tobytes(),check=True)
    temp.replace(AUDIO/temp.name)

if __name__ == '__main__':
    original.mkdir(exist_ok=True,parents=True)
    for path in AUDIO.glob('*.mp3'):
        if not (original/path.name).exists():
            if b'SWAC_COLL' not in path.read_bytes():
                raise ValueError(f'需要原始录音 {path}')
            copy2(path,original)
    keys = tones()
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(encode,keys))
    for path in AUDIO.glob('*.mp3'):
        if path.stem not in keys:
            path.unlink()
