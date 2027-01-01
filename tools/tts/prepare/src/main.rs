use std::{
    io::{self, BufRead, Write},
    path::Path,
};
use zh_frontend::{
    erhua,
    g2p::{CharToken, ClauseItem, ResolutionSource, WordUnit},
    lexicon::Lexicon,
    sandhi,
    symbols::*,
    MiliYomiZh,
};
fn main() {
    let bytes = miniz_oxide::inflate::decompress_to_vec_zlib(include_bytes!(
        "../../../../.work/zh_frontend/data/jieba_dict.zlib"
    ))
    .unwrap();
    let jieba = jieba_rs::Jieba::with_dict(&mut io::Cursor::new(bytes)).unwrap();
    let lex = Lexicon::load_embedded();
    let yomi = MiliYomiZh::from_file(Path::new(&std::env::args().nth(1).unwrap())).unwrap();
    let mut out = io::BufWriter::new(io::stdout());
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let (text, reading) = line.split_once('\t').unwrap();
        let py: Vec<_> = reading.split_whitespace().collect();
        let chars: Vec<_> = text.chars().collect();
        assert_eq!(chars.len(), py.len(), "{text}");
        let breaks = yomi.predict(text).breaks;
        let mut data = vec![];
        let mut cuts = vec![];
        let mut start = 0;
        for end in 0..=chars.len() {
            if end < chars.len() && chars[end].is_alphabetic() {
                continue;
            }
            let mut items = vec![];
            let clause: String = chars[start..end].iter().collect();
            let mut i = start;
            for tag in jieba.tag(&clause, true) {
                let mut tokens = vec![];
                for (j, ch) in tag.word.chars().enumerate() {
                    let mut syl = parse_pinyin(py[i]).unwrap_or_else(|| panic!("{text} {}", py[i]));
                    let is_erhua = ch == '儿'
                        && (syl.tone == 5
                            || erhua::is_productive_erhua_at(
                                &chars,
                                i,
                                j == 0 && tag.word.chars().count() > 1,
                                tag.tag,
                            ));
                    if is_erhua {
                        syl.tone = 5;
                    }
                    let lexical_tone = if syl.tone == 5 && ch == '个' {
                        4
                    } else {
                        syl.tone
                    };
                    tokens.push(CharToken {
                        ch,
                        syl,
                        lexical_tone,
                        is_erhua,
                        no_sandhi: false,
                        source: ResolutionSource::SingleCharFallback,
                        settled: true,
                        char_pos: i,
                        span: None,
                    });
                    i += 1;
                }
                items.push(ClauseItem::Word(WordUnit {
                    surface: tag.word.into(),
                    pos: tag.tag.into(),
                    tokens,
                    is_pre_phonemized: false,
                }));
            }
            assert_eq!(i, end);
            sandhi::apply_clause_sandhi(&mut items, &jieba, &lex);
            // 补全 zh_frontend 漏掉的“一”字变调（如一排、一队、一级级、孤零零一个、一日三餐、一月月等）
            let flat: Vec<(char, u8)> = items
                .iter()
                .flat_map(|it| match it {
                    ClauseItem::Word(w) => w.tokens.iter().map(|t| (t.ch, t.lexical_tone)).collect(),
                    _ => vec![],
                })
                .collect();
            let mut fidx = 0usize;
            for item in &mut items {
                if let ClauseItem::Word(w) = item {
                    for t in &mut w.tokens {
                        if t.ch == '一' && fidx + 1 < flat.len() {
                            let prev = if fidx > 0 { Some(flat[fidx - 1].0) } else { None };
                            let prev2 = if fidx > 1 { Some(flat[fidx - 2].0) } else { None };
                            let (next_ch, next_tone) = flat[fidx + 1];
                            let next2 = if fidx + 2 < flat.len() { Some(flat[fidx + 2].0) } else { None };
                            // 动词重叠 V一V（如称一称、量一量、摸一摸）里的“一”读轻声，避开 一X一X 与非动词
                            if prev == Some(next_ch)
                                && prev2 != Some('一')
                                && next2 != Some('一')
                                && !matches!(next_ch, '一' | '上' | '块' | '字' | '把' | '笔' | '边' | '页' | '会')
                            {
                                t.syl.tone = 5;
                            } else if t.syl.tone == 1 || prev == Some('一') || next_ch == '一' {
                                // “一一收起来”里两个“一”都读本音
                                let keep = prev == Some('一') || next_ch == '一' || matches!(
                                    prev,
                                    Some('第' | '十' | '初' | '统' | '周' | '期' | '六' | '万' | '之' | '唯' | '历' | '月' | '字' | '是' | '大' | '多')
                                ) || matches!(next_ch, '二' | '三' | '楼' | '号')
                                    || (next_ch == '月' && next2 == Some('一'));
                                t.syl.tone = if keep { 1 } else if next_tone == 4 { 2 } else { 4 };
                            }
                        }
                        fidx += 1;
                    }
                }
            }
            for item in items {
                if let ClauseItem::Word(w) = item {
                    let wlen = w.tokens.len();
                    for (j, t) in w.tokens.into_iter().enumerate() {
                        if let Some(id) = t.syl.initial {
                            data.push(id)
                        }
                        data.push(34 + (t.syl.final_id - 34) * 5 + t.syl.tone - 1);
                        let k = t.char_pos;
                        if k + 1 < end && breaks[k] > 0 && chars[k + 1] != '儿' {
                            let bpos = data.len();
                            data.push(4 + breaks[k].min(2));
                            // 非标点切分点：必须在词尾、不在的地得了着过们儿前、不在叠词中间、不在紧结合虚词后或趋向补语前
                            let word_end = j + 1 == wlen;
                            let bad_next = "的地得了着过们儿啊呀呢吗吧啦".contains(chars[k + 1])
                                || (k + 2 < end
                                    && matches!(
                                        (chars[k + 1], chars[k + 2]),
                                        ('出' | '下' | '起' | '进' | '过' | '上', '来' | '去')
                                    ));
                            let bad_prev = wlen == 1
                                && "就能会要把被给让在向往从对跟和与或而但却也都很太不没最更再又还才"
                                    .contains(chars[k]);
                            let redup = chars[k] == chars[k + 1]
                                || (k > start && k + 2 < end && chars[k - 1] == chars[k + 1] && chars[k] == chars[k + 2])
                                || (k > start && k + 2 < end && chars[k - 1] == chars[k] && chars[k + 1] == chars[k + 2])
                                || (k > start && chars[k] == '一' && chars[k - 1] == chars[k + 1])
                                || (k + 2 < end && chars[k + 1] == '一' && chars[k] == chars[k + 2])
                                || (k > start && k + 2 < end && chars[k - 1] == '一' && chars[k + 1] == '一')
                                || (k + 2 < end && chars[k + 1] == chars[k + 2]);
                            if word_end && !bad_next && !bad_prev && !redup {
                                cuts.push(u8::try_from(bpos).unwrap());
                            }
                        }
                    }
                }
            }
            if end < chars.len() {
                let bpos = data.len();
                match chars[end] {
                    '，' | '：' => { data.push(7); cuts.push(u8::try_from(bpos).unwrap()); }
                    '、' => { data.push(6); cuts.push(u8::try_from(bpos).unwrap()); }
                    '。' => { data.push(8); cuts.push(u8::try_from(bpos).unwrap()); }
                    '？' => { data.push(9); cuts.push(u8::try_from(bpos).unwrap()); }
                    '！' => { data.push(10); cuts.push(u8::try_from(bpos).unwrap()); }
                    '《' | '》' => (),
                    _ => panic!("{text}"),
                }
            }
            start = end + 1;
        }
        out.write_all(&[u8::try_from(data.len()).unwrap()]).unwrap();
        out.write_all(&data).unwrap();
        out.write_all(&[u8::try_from(cuts.len()).unwrap()]).unwrap();
        out.write_all(&cuts).unwrap();
    }
}
