from pathlib import Path
import json, re

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parents[1] / 'public'
AUDIO = PUBLIC / 'audio/syl'
DICT = PUBLIC / 'data/dict.json'
WORDS = PUBLIC / 'data/words.json'

def tones():
    keys = []
    for item in (HERE/'tones.txt').read_text().split():
        base, numbers = re.fullmatch('([a-z]+)([1-4]+)',item).groups()
        keys.extend(base+n for n in numbers)
    assert keys == sorted(set(keys))
    return keys

from pypinyin import Style, lazy_pinyin
from pypinyin.contrib.tone_convert import to_tone
from readings import fix

def selection():
    return dict(row.split() for row in (HERE/'selection.txt').read_text().splitlines())

def read_json(path):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError(f'{path} 重复键')
        return obj
    return json.loads(path.read_text(), object_pairs_hook=unique)

def annotate(s, sentence=False):
    result = lazy_pinyin(s, style=Style.TONE, errors=list)
    for i,c in enumerate(s):
        if c in '一不':
            result[i] = {'一':'yī','不':'bù'}[c]
    override(s, result)
    if sentence:
        result = fix(s, result)
        # 人工定的词说了算，逐字的规则盖不掉它。
        override(s, result, 2)
    return ' '.join(result)

def override(s, result, shortest=1):
    for phrase, value in OVERRIDES.items():
        if len(phrase) < shortest:
            continue
        at = s.find(phrase)
        while at >= 0:
            if not (len(phrase) == 2 and phrase[0] != phrase[1]
                    and at > 0 and s[at - 1] == phrase[0]
                    and at + 2 < len(s) and s[at + 2] == phrase[1]):
                result[at:at+len(phrase)] = value.split()
            at = s.find(phrase, at+len(phrase))

OVERRIDES = {
    '妈妈':'mā ma','爸爸':'bà ba','姐姐':'jiě jie','哥哥':'gē ge','弟弟':'dì di',
    '妹妹':'mèi mei','爷爷':'yé ye','奶奶':'nǎi nai','知道':'zhī dao','时候':'shí hou',
    '朋友':'péng you','孩子':'hái zi','眼睛':'yǎn jing','耳朵':'ěr duo','头发':'tóu fa',
    '衣服':'yī fu','漂亮':'piào liang','喜欢':'xǐ huan','东西':'dōng xi','太阳':'tài yáng'
}

OVERRIDES.update(read_json(HERE/'pronunciation.json'))
# 长的后套，才盖得住里面的短词。
OVERRIDES = dict(sorted(OVERRIDES.items(), key=lambda x: len(x[0])))

def build():
    order = selection()
    extra = read_json(HERE/'more-words.json')
    pictures = read_json(HERE/'pictures.json')
    rows = {}
    for path in sorted((HERE/'src').glob('*.json')):
        for key, data in read_json(path).items():
            c,k = key.split('|')
            if key in rows or c not in order[k]:
                raise ValueError(f'{path} {key}')
            words, e, *ep = data
            words = words + extra.pop(key, [])
            w = [word if isinstance(word,list) else [word,annotate(word)] for word in words]
            row = dict(w=w,e=e,ep=ep[0] if ep else annotate(e, True))
            pic = pictures.get(key,pictures.get(c))
            if pic:
                row['pic'] = Path(pic).stem.removesuffix('_3d')
            rows[key] = row
    syllables, entries = {}, {}
    for k in tones():
        chars = [c for c in order.get(k,'') if c+'|'+k in rows]
        syllables[k] = dict(p=to_tone(k),c=chars)
        for c in chars:
            key = c+'|'+k
            entries[key] = rows[key]
    assert len(entries)==len(rows)
    assert not extra, f'more-words.json 里没有这些字：{list(extra)[:9]}'
    return dict(syllables=syllables,entries=entries)

def meanings():
    found = {}
    for path in sorted((HERE/'meanings').glob('*.json')):
        for key, text in read_json(path).items():
            if key in found:
                raise ValueError(f'{path} 重复 {key}')
            found[key] = text
    return found

def glossary(data):
    texts = meanings()
    keys = dict.fromkeys('|'.join(w) for row in data['entries'].values() for w in row['w'])
    return {k: [texts[k], annotate(texts[k], True)] for k in keys if k in texts}

if __name__ == '__main__':
    data = build()
    DICT.parent.mkdir(exist_ok=True,parents=True)
    DICT.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
    words = glossary(data)
    WORDS.write_text(json.dumps(words,ensure_ascii=False,separators=(',',':'))+'\n')
    print(len(words), '个词语的意思')
    print(len(data['syllables']), '音节', len(data['entries']), '词条')
