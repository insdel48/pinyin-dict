# 拼音小字典

给刚学拼音的孩子用。点首页上方的「点一下，读拼音」，看到「我在听」就可以读。可以读一个音、一个词，也可以把声母、介音、韵母和拼好的音连起来读，比如「x—i—ang—xiang」。也能直接点首页的声母和韵母，先点哪个都行，再选下方的声调。

- 碰到不会读的字，点「写一写」，用手指照着书上的字写。每写一笔就会出现相似的字。点一个听读音、看解释，点「‹」回来还能接着写。写错了可以「退一笔」或「重写」。笔迹不上传，装好后断网也能查。
- 没听准时，点熟悉的字和拼音试听，选完还能换。点「听自己」才会先放刚才的声音，再放标准读音。孩子的声音只供当次回听，不保存、不上传。
- 点字条换字，点大字或图听读音和第一个词。多音字可以直接换读音，比如从「长短」的 cháng 换到「长大」的 zhǎng。点词听读音、看意思，再点一次回到字的解释。「更多字」里能换声调，看全部字和词。
- 点相似音可以换到那个音的字页。点「比一比」，横屏左右对照，竖屏上下对照，读到哪边哪边亮。点口型图看舌头怎么动，点大图重听。没有相似音时可以听四声连读，播放中再点一次就停。
- 读词语时，有录音就自动读。点词里的字看详情，点顶部的词返回。没查到词也能点拼音看字。

切到后台会释放麦克风。没有账号和统计。安卓 Chrome 菜单里选择「添加到主屏幕」即可安装。

## 开发和检查

使用 Node.js 22.12 以上、Python 3.12 和 curl。在仓库根目录执行以下命令。

```sh
npm ci
python3 -m venv node_modules/.venv
. node_modules/.venv/bin/activate
python -m pip install -r tools/content/requirements.txt -r tools/fonts-requirements.txt
npm run dev
```

打开终端显示的地址，路径为 `/pinyin-dict/`。麦克风需要 localhost 或 HTTPS。可直接访问 `#/write`、`#/shi1/狮`、`#/vs/shi1/si/狮`、`#/more/shi1/狮` 和 `#/word/shi1-zi5`。旧地址 `#/spell` 直接打开首页。没有正式字库时，开发和构建使用 `tests/fixtures/` 的小样本。开发服务不注册离线缓存。

```sh
python tools/content/check.py
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

`npm test` 首次运行会下载并校验测试模型，保存在 `node_modules/.cache/model/`。浏览器测试自行启动生产预览，用本地识别文件和样本配音补齐测试环境，检查假麦克风、断网重开、下载失败重试、词语与单字切换、20 字横滑和八种屏幕的深浅色布局。还会在 1152×620、800×1180、390×780 下逐条检查字页和「更多字」的注音字号、触控区和内容边界。单独运行 `node tests/browser.mjs 截图目录` 可以保存截图。手工预览用 `npm exec vite preview`。

GitHub Actions 在推送和合并请求时执行上述检查，只有 main 推送通过后才发布。仓库 Pages 发布来源需选 GitHub Actions。

## 加字和配图

1. 在 `tools/content/selection.txt` 对应音节下按常用程度加入汉字，排第一的字会默认选中。多音字分别处理。表外字和要防止漏收的读音也要登记在 `check.py` 的 `REQUIRED_READINGS` 里。新增音节还需更新 `tones.txt` 并补齐 `public/audio/syl/` 的录音。
2. 在 `tools/content/src/` 的 JSON 文件里添加词条，例如 `"狮|shi1": [["狮子", "海狮"], "草原上的大猫，雄狮脖子上围着一圈蓬蓬的毛。"]`。词语可直接写成 `["狮子", "shī zi"]` 指定读音，给已有的字补词写在 `more-words.json`。每个词的意思写在 `meanings/` 里，键是「词|拼音」，漏写时检查会列出来。核对自动生成的逐字注音，词语例外见 `pronunciation.json`，解释里的多音字规则见 `readings.py`。配图在 `pictures.json` 记录来源，并把对应 WebP 放进 `public/pics/`。
3. 运行 `python tools/content/build.py` 生成 `public/data/dict.json` 和 `words.json`，按「重建解释读音」一节重建读音，字表有增减时还要重建手写字库，再运行字库检查、补词语录音和构建。格式见[数据约定](docs/数据约定.md)。

构建先运行 `tools/fonts.py`，从正式字库和 `src/copy.ts` 收字，附加完整拼音字母和声调。首次从固定版本下载两套字体，核对 SHA-256 后缓存在 `node_modules/.cache/fonts/`。生成 `public/fonts/` 下的 WOFF2 子集，源字体或输出缺字会列出字符和码位并中止。

## 重建手写字库

日常使用无需重建。加字或删字后，准备 [hanzi-writer-data 2.0.1](https://www.npmjs.com/package/hanzi-writer-data/v/2.0.1) 的解压目录，里面应有每个字的 JSON 文件和 `ARPHICPL.TXT`。下面的路径可以换成自己的目录。缺字的拼法见[来源](docs/来源.md)。

```sh
python tools/strokes.py ../gen/strokes/package
npm test
node tests/handwriting.mjs ../gen/strokes/package
npm run build
node tests/write-speed.mjs
node tests/layout.mjs 截图/write
```

手写测试脚本使用 Node.js 22.18 及以上。第一项手写测试给每个字加上相同规则的随机变化，每次重跑样本相同。轻度改变大小、倾斜、位置、笔画比例和抖动，重度再打乱笔顺、连接和拆开笔画。另测三套乱序样本，分别只连笔、只断笔、每笔倒着写，避免连笔和断笔抵消。单笔字没有别的笔可连。形近字每组依次列出首选命中数、前八命中数、整组同时出现的次数。测速用降速六倍的 Chromium，单独测每次抬笔后的计算时间。最后一项检查布局并保存七套截图。

## 补词语录音

在装有 mlx-audio、FFmpeg 和两个本地模型的 Apple 芯片 Mac 上运行。

```sh
uv pip install --target tools/voice/.deps pypinyin==0.55.0
~/.local/share/uv/tools/mlx-audio/bin/python tools/voice/make.py --dict public/data/dict.json --only-missing
```

默认读取正式字库，输出到 `public/audio/word/`。可用 `--shard 1/4` 到 `--shard 4/4` 分片。用 `--sample --limit 5` 处理样本前五个词，输出到 `tests/fixtures/audio/`。默认跳过已存在的文件，`--only-missing` 在应用条数限制前先排除已有文件。单字词不另配词语音。

词语文件名含原词和带调拼音。改词或改词音后补新文件。命名见 `src/data/keys.ts`。构建和开发服务启动时扫描实际 MP3 生成 `public/data/audio.json`，没有词语录音时仍可点读已有的解释，手机的词语按钮也不放喇叭，把宽度留给拼音。

本机 Qwen3-TTS CustomVoice 用 Serena 配音，剪静音、统一响度后输出单声道 24 kHz、32 kbps MP3。Qwen3-ASR 听写成品，词语按字库提供的逐字拼音核对，忽略标点，处理数字写法、轻声、一和不的变调、同音字和多音字的合法读音。听写文本不能直接验证实际声调。换字或加停顿只影响合成器输入。每条最多试五次，每 50 条在 `tools/voice/.work/` 保存进度，录音超过正常时长或听写夹着字母的也重录。失败记录见 `tools/voice/failed.json`，个别始终录不准的词加 `--join`，用单字录音按变调拼成（沿用 audio-cmn 的许可）。部分轻声取自已有词语录音，缺少合适音节时跳过。

## 重建解释读音

字义和词义共用本站的合成器和素清音色，合计约 5.47 MB，读音数据约 0.88 MB。整站构建约 81 MB。点解释时喇叭会在准备期间闪动，声音好了自动读，点别处取消。下载失败后再点即可重试。

发布文件已入库。改解释、注音或条目顺序后，用 Rust、Python 和 [mili-tts v0.3.1](https://github.com/kevinzhow/mili-tts/tree/v0.3.1) 重建。把[对应版本的权重](https://huggingface.co/kevinzhow/mili-tts/tree/v0.3.1)中的 mili-yomi-zh-q4_1.gguf 放在 .work 下。以下命令在项目根目录运行。

```sh
mkdir -p .work
git clone --depth 1 --branch v0.3.1 https://github.com/kevinzhow/mili-tts .work/mili
cp -R .work/mili/zh_frontend .work/zh_frontend
python tools/tts/data.py .work/mili-yomi-zh-q4_1.gguf
python tools/content/check.py
```

改测试样本时给 data.py 加 `--sample`。只有改动合成器才需要重编，安装 Rust 的 wasm32-unknown-unknown 目标和 wasm-bindgen-cli 0.2.130 后运行 `sh tools/tts/build.sh`。模型和许可来源见[来源](docs/来源.md)。

离线听写使用 Node.js 22.18 以上和装有 mlx-audio、scipy、pypinyin 的 Apple 芯片 Mac。在新的输出目录中运行，听写中断可沿用该目录继续。合成和页面共用同一个模块，24 kHz 单声道浮点数据约占 11 GB。听写结果逐条保存在 heard.jsonl，第二项为是否通过，需逐条核对未通过的原文和听写。听写不能直接验证声调。

```sh
node tools/tts/render.mjs .work/listen
python tools/tts/check.py .work/listen
```

## 识别文件与离线

首次打开会从 [npmmirror](https://registry.npmmirror.com/onnxruntime-web/1.23.2/files/dist/ort-wasm-simd-threaded.wasm) 下载 ONNX Runtime Web 1.23.2 的 WASM，从[魔搭](https://www.modelscope.cn/models/pkufool/icefall-kws-zipformer-zh-en-3M-2025-12-20) 下载版本 `541d04e28be57efc6fdf46a341da09e043a37b52` 的 encoder、decoder、joiner 和词表。采用 chunk 16、left 64，encoder 和 joiner 为 int8。下载地址和 SHA-256 见 `src/asr/files.json`。识别线程校验通过后才写入浏览器 Cache Storage，失败可点「再试一次」。发布包不包含这五个文件。

首次打开时先显示首页，同时加载字库、音频清单和字体，词语的意思和手写笔画随后到。写字板不必等笔画下载完，写好的字会在下载后自动识别。生产版装好界面和字库、下载完识别文件后就能断网重开并识别。音节读音和图片等识别就绪后在后台逐个保存，点读优先，中断后重开或恢复联网会继续补缺。还没存好的图片和读音需要联网。词语只保存听过的录音。解释读音数据随字库在安装时一并预缓存；识别准备结束后，从本站下载解释合成器和音色，按 SHA-256 校验并缓存。保存完即可断网重开，没听过的解释也能读。更新时只取有变化的文件，并自动清除旧版解释录音。

重新打开或切回页面时会检查版本，更新沿用内容未变的文件。首次接管时，支持跨源隔离的浏览器可自动刷新一次以启用多线程。已经交互、正在录音或播放时不会自动刷新，下次打开使用新版。

## 来源与许可

- [模型发布说明](https://www.modelscope.cn/models/pkufool/icefall-kws-zipformer-zh-en-3M-2025-12-20/resolve/541d04e28be57efc6fdf46a341da09e043a37b52/README.md)和参考实现 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 均为 Apache-2.0。[ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 为 MIT，protobufjs 为 BSD-3-Clause。录音和梅尔特征参考「口语课堂」。
- 选字以《通用规范汉字表》一级字表为基础，补充孩子在姓名、故事、课本和日常生活中常见的字和读音。参考 jieba 词频，pypinyin 辅助注音，两项工具均为 MIT。补充字音的释义由 Gemini 撰写，经核对后收录。图标和口腔图由本项目绘制。正式配图来自 Microsoft Fluent Emoji 3D（MIT）。字库与插图详见[来源和许可](docs/来源.md)。
- 音节录音来自 Chen Wang 的 [Audio-cmn](https://github.com/hugolpz/audio-cmn)（CC BY-SA 3.0），剪静音、调响度并转码。样本 MP3 和测试用 chen-shi1.wav、xing1.wav 沿用同一许可。shi1.wav 来自 [davinfifield](https://github.com/davinfifield/mp3-chinese-pinyin-sound)（Unlicense）。测试 WAV 均转为 16 kHz 单声道并补静音。
- [霞鹜文楷](https://github.com/lxgw/LxgwWenKai) 和 [Andika](https://software.sil.org/andika/) 均为 SIL OFL 1.1，许可原文见 `public/fonts/`。Andika 子集内部改名为 PinyinReader。
- 解释由设备上的 [mili-tts](https://github.com/kevinzhow/mili-tts) 素清音色合成。词语配音和听写使用 [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) 和 [Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR)（Apache-2.0）。
