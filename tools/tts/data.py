from pathlib import Path
import hashlib, json, subprocess, sys

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'public/data'

def rows(folder=DATA):
    entries = json.loads((folder/'dict.json').read_text())['entries']
    words = json.loads((folder/'words.json').read_text()) if (folder/'words.json').exists() else {}
    return [(k,v['e'],v['ep']) for k,v in entries.items()] + [(k,*v) for k,v in words.items()]

def digest(records, payload):
    return hashlib.sha256(json.dumps(records,ensure_ascii=False).encode()+payload).digest()

def prepare(record):
    from pypinyin.contrib.tone_convert import to_tone3
    key,text,reading=record
    py=reading.split()
    return text+'\t'+' '.join(to_tone3(p,neutral_tone_with_five=True) if p.isalpha() else p for p in py)+'\n'

def split(d, valid=None):
 n=sum(x>=34 for x in d)
 if n<16:return d
 allowed = set(valid) if valid is not None else None
 cuts=[(abs(2*sum(x>=34 for x in d[:i])-n)+(0 if x>=7 else 5 if x==6 else 9),i) for i,x in enumerate(d) if 5<=x<=10 and (allowed is None or i in allowed) and 4<=sum(x>=34 for x in d[:i])<=n-4]
 if not cuts:return d
 i=min(cuts)[1]
 # 标点处保留原标点（有长停顿和收尾语气），非标点处用 #1（短停顿、语气不收尾）
 mark = d[i] if d[i] >= 7 else 5
 return d[:i]+bytes([mark,0])+d[i+1:]

def adjust(raw_row, stage, valid=None):
    d = split(raw_row, valid)
    if stage == 1: return d.replace(b'\x05', b'').replace(b'\x06', b'\x05')
    if stage == 2: return d.replace(b'\x05', b'\x06')
    if stage == 3: return d.replace(b'\x07', b'\x06').replace(b'\x05', b'')
    if stage == 4: return d.replace(b'\x07', b'\x06').replace(b'\x05', b'\x06')
    if stage == 5: return raw_row
    if stage == 6: return d.replace(b'\x05', b'').replace(b'\x06', b'')
    if stage == 7: return d[:-1] + (b'\x07' if d.endswith(b'\x08') else d[-1:])
    if stage == 8: return d.replace(b'\x06', b'\x07').replace(b'\x05', b'\x06')
    if stage == 9: return raw_row.replace(b'\x05', b'').replace(b'\x06', b'\x05')
    return d

def pack(records,raw):
    fixes_path = Path(__file__).resolve().parent / 'fixes.json'
    fixes = json.loads(fixes_path.read_text()) if fixes_path.exists() else {}
    result = bytearray()
    pos=0
    for key,text,py in records:
        size=raw[pos]
        raw_row=raw[pos+1:pos+1+size]
        pos+=1+size
        csize=raw[pos]
        valid=raw[pos+1:pos+1+csize]
        pos+=1+csize
        d=adjust(raw_row, fixes.get(key, 0), valid)
        assert sum(x>=34 for x in d)==sum(c.isalpha() for c in text), key
        result.append(len(d))
        result.extend(d)
    assert pos==len(raw)
    return digest(records,result)+result

def synced(folder=DATA):
    path=folder/'speech.bin'
    if not path.exists():return False
    data=path.read_bytes()
    return data[:32]==digest(rows(folder),data[32:])

if __name__=='__main__':
    folder=ROOT/'tests/fixtures' if '--sample' in sys.argv else DATA
    records=rows(folder)
    cmd=['cargo','run','--locked','--release','--manifest-path','tools/tts/prepare/Cargo.toml','--',sys.argv[1]]
    payload=subprocess.run(cmd,input=''.join(map(prepare,records)).encode(),stdout=subprocess.PIPE,check=True).stdout
    (folder/'speech.bin').write_bytes(pack(records,payload))
