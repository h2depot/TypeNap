import { fileExtension } from './assetFileTypes';

// Each entry contains extensions, a format name, and friendly Japanese / English explanations.
// AI format references
// https://huggingface.co/docs/safetensors/index
// https://huggingface.co/docs/hub/gguf
const entries = [
    ['wav', 'WAV', '音声を保存する形式だよ。圧縮しないPCM音声によく使われていて、録音や音声編集で見かけるよ。音楽プレーヤーや音声編集アプリで開けるけれど、保存方式によって対応は変わるよ。', 'An audio format often used for uncompressed PCM recordings and audio editing. Open it with an audio player or editor. Support depends on the encoding inside.'],
    ['mp3', 'MP3', '音声を小さく圧縮する形式だよ。幅広いプレーヤーで再生できて、音楽や音声の配布によく使われるよ。圧縮で失われた音の情報は、元には戻せないよ。', 'A widely supported compressed audio format for music and speech. Open it in an audio player. Lossy compression discards some audio information.'],
    ['flac', 'FLAC', '音の情報を失わずに圧縮する音声形式だよ。音楽を高い品質で保存したいときに使われるよ。FLACに対応するプレーヤーや音声編集アプリで開けるよ。', 'A lossless audio format that preserves the original audio information while compressing it. Use a FLAC-compatible player or audio editor.'],
    ['aac', 'AAC', '音声を効率よく圧縮する形式だよ。音楽配信や動画の音声にも使われるよ。AAC対応の音楽プレーヤーで再生できるよ。', 'A compressed audio format also used for music distribution and video soundtracks. Open it in an AAC-compatible audio player.'],
    ['m4a', 'M4A', '音声を入れるMP4系のファイルだよ。AACで圧縮した音声や、音の情報を失わないALAC音声などが入るよ。対応する音楽プレーヤーで開いてね。', 'An MP4-based audio container, commonly holding AAC or lossless ALAC audio. Open it with a player that supports the audio encoding inside.'],
    ['ogg', 'Ogg', '音声などを入れるコンテナ形式だよ。VorbisやOpusで圧縮した音声によく使われるよ。中の音声形式に対応したプレーヤーで再生してね。', 'A container often used for Vorbis or Opus audio. Use a player that supports the encoding inside.'],
    ['mp4', 'MP4', '動画や音声、字幕などをまとめて入れる形式だよ。動画プレーヤーで開けるよ。同じMP4でも、中の映像や音声の圧縮方式によって再生できるアプリは変わるよ。', 'A container for video, audio, and subtitles. Open it in a video player. Playback depends on the video and audio codecs inside.'],
    ['mov', 'QuickTime Movie', 'AppleのQuickTimeで使われてきた動画の形式だよ。撮影や動画編集でもよく見かけるよ。QuickTime Playerや対応する動画編集アプリで開けるよ。', 'A QuickTime video container commonly used in recording and editing. Open it with QuickTime Player or a compatible video editor.'],
    ['avi', 'AVI', '映像と音声をまとめる動画形式だよ。Windowsで長く使われてきたよ。動画プレーヤーで開けるけれど、中の圧縮方式に対応している必要があるよ。', 'A video and audio container long used on Windows. Use a video player that supports the codecs inside.'],
    ['mkv', 'Matroska', '複数の音声や字幕もまとめられる動画コンテナだよ。映画や長い動画の保存で見かけるよ。Matroskaに対応する動画プレーヤーで開いてね。', 'A video container that can hold multiple audio and subtitle tracks. Open it with a Matroska-compatible video player.'],
    ['webm', 'WebM', 'Webでの動画配信によく使われる形式だよ。対応するブラウザーや動画プレーヤーで再生できるよ。映像や音声の圧縮方式によって対応が変わることもあるよ。', 'A media container commonly used for web video. Open it in a compatible browser or video player. Codec support can vary.'],
    ['zip', 'ZIP', '複数のファイルをまとめて圧縮できる形式だよ。ファイルの受け渡しや保存によく使われるよ。OSの展開機能や圧縮・展開アプリで中身を取り出せるよ。', 'An archive format for bundling and compressing files. Extract it with your operating system or an archive utility.'],
    ['7z', '7-Zip', '複数のファイルを高い圧縮率でまとめられる形式だよ。7-Zipなどの対応する展開アプリで中身を取り出せるよ。暗号化されている場合はパスワードが必要だよ。', 'An archive format offering high compression. Extract it with 7-Zip or another compatible utility. Encrypted archives require a password.'],
    ['rar', 'RAR', 'ファイルをまとめて圧縮する形式だよ。分割された複数のファイルになっていることもあるよ。対応する展開アプリを使って、分割されている場合は一式を揃えてね。', 'A compressed archive format that may be split into several volumes. Use a compatible archive utility and keep all volumes together.'],
    ['tar', 'TAR', '複数のファイルやフォルダーをひとまとめにする形式だよ。TAR自体には圧縮の役割はなく、gzipなどと組み合わせることが多いよ。対応するアーカイブアプリで展開できるよ。', 'An archive that bundles files and folders without compressing them itself. It is often combined with gzip or xz. Open it with an archive utility.'],
    ['gz', 'gzip', 'データをgzipで圧縮したファイルだよ。単体のファイルや、TARでまとめたデータの圧縮に使われるよ。gzip対応の展開アプリで元に戻せるよ。', 'Data compressed with gzip, often a single file or a TAR archive. Decompress it with a gzip-compatible utility.'],
    ['xz', 'XZ', 'データを高い圧縮率で保存するための形式だよ。ソフトウェアの配布などで見かけるよ。XZに対応する展開アプリで解凍できるよ。', 'A compressed format often used for software distribution. Decompress it with an XZ-compatible archive utility.'],
    ['tar.gz tgz', 'TAR + gzip', '複数のファイルをTARでまとめて、gzipで圧縮したものだよ。ソフトウェアやデータの配布によく使われるよ。対応する展開アプリで中身を取り出せるよ。', 'A TAR archive compressed with gzip, commonly used to distribute software and data. Extract it with a compatible archive utility.'],
    ['tar.xz txz', 'TAR + XZ', '複数のファイルをTARでまとめて、XZで圧縮したものだよ。対応する展開アプリを使うと、中のファイルやフォルダーを取り出せるよ。', 'A TAR archive compressed with XZ. Extract its files and folders with a compatible archive utility.'],
    ['iso', 'ISO disc image', 'CDやDVDなどのディスクの内容をひとつにまとめたイメージファイルだよ。OSの配布などで見かけるよ。対応するOSでマウントすると、ディスクのように中身を開けるよ。', 'A disc image used to store CD or DVD contents, including operating system installers. Mount it with a compatible operating system to browse its contents.'],
    ['img', 'Disk image', 'ディスクやメモリーカードなどの内容を保存するイメージファイルによく使われる拡張子だよ。別の用途でも使われるから、配布元の説明を確認してね。ディスクイメージなら対応ツールで開けるよ。', 'An extension often used for disk or memory card images, but also used by other formats. Check the source documentation to choose a compatible tool.'],
    ['dmg', 'Apple Disk Image', 'Macで使うディスクイメージだよ。アプリの配布によく使われていて、Finderで開くと中身がディスクのように表示されるよ。アプリの導入は、配布元の手順に沿って進めてね。', 'A macOS disk image often used to distribute apps. Open it in Finder to mount it, then follow the publisher’s installation instructions.'],
    ['vhd', 'Virtual Hard Disk', '仮想マシンなどで使う仮想ディスクの形式だよ。OSやデータがディスクごと入っていることがあるよ。対応する仮想化アプリやOSのディスク管理機能で扱えるよ。', 'A virtual disk used by virtual machines and disk tools. It can contain an operating system and data. Use compatible virtualization or disk management software.'],
    ['vhdx', 'Virtual Hard Disk v2', 'VHDを発展させた仮想ディスク形式だよ。Hyper-Vなどで使われるよ。対応する仮想化アプリやWindowsのディスク管理機能で扱ってね。', 'A virtual disk format used by Hyper-V and compatible tools. Open it with supported virtualization software or Windows disk management tools.'],
    ['vmdk', 'Virtual Machine Disk', 'VMwareなどの仮想マシンで使う仮想ディスクだよ。複数のファイルに分かれていることもあるよ。関連ファイルを揃えて、対応する仮想化アプリで使ってね。', 'A virtual disk used by VMware and compatible virtual machines. It may rely on several files. Keep related files together and use compatible virtualization software.'],
    ['exe', 'Windows executable', 'Windows向けのプログラムだよ。アプリ本体やインストーラーなどが入っているよ。開くとプログラムが実行されるので、入手元を確かめてからWindowsで使ってね。', 'A Windows program, such as an application or installer. Opening it runs code. Verify its source before running it on Windows.'],
    ['msi', 'Windows Installer', 'Windows Installerでアプリを導入するためのパッケージだよ。インストールや修復、削除の情報が入っているよ。入手元を確かめてからWindowsで開いてね。', 'A Windows Installer package containing installation, repair, and removal information. Verify its source before opening it on Windows.'],
    ['msix', 'MSIX package', 'Windows向けアプリを配布・インストールするためのパッケージだよ。対応するWindowsのアプリインストーラーで開けるよ。導入には署名やOSなどの条件が合う必要があるよ。', 'A Windows application package. Open it with App Installer on a supported Windows system. Installation depends on signing and system requirements.'],
    ['apk', 'Android package', 'Android向けアプリのインストール用パッケージだよ。Android端末や対応するエミュレーターで使うよ。インストールするとアプリが動くので、入手元を確かめてね。', 'An Android application installation package. Use it on Android or a compatible emulator. Verify the source before installing the app.'],
    ['pkg', 'Installation package', 'Macのアプリなどを導入するインストール用パッケージによく使われる拡張子だよ。Mac向けならインストーラで開けるよ。別のOSや機器でも使われる名前なので、配布元の説明も確認してね。', 'An extension commonly used for macOS installer packages, but also used by other systems. For a Mac package, use Installer and follow the publisher’s instructions.'],
    ['app', 'macOS application', 'Macのアプリ本体を表す拡張子だよ。Finderではひとつのアプリに見えるけれど、通常は複数のファイルをまとめたフォルダー構造になっているよ。入手元を確かめてからMacで起動してね。', 'A macOS application bundle. Finder shows it as an app, though it is usually a directory containing multiple files. Verify its source before launching it on a Mac.'],
    ['command', 'macOS shell script', 'Macでターミナルから命令を実行するためのスクリプトだよ。実行権限などの条件が揃うと、Finderから開いて実行できるよ。実行前にテキストエディターで内容と入手元を確かめてね。', 'A shell script commonly launched through Terminal on macOS when permissions allow. Inspect its contents in a text editor and verify its source before running it.'],
    ['sh', 'Shell script', 'シェルで実行する命令を書いたテキストファイルだよ。MacやLinuxなどで使われるよ。エディターで内容を読めるよ。実行する場合は、内容や入手元、必要なシェルを確かめてね。', 'A text file containing shell commands, commonly used on macOS and Linux. Read it in a text editor. Check its contents, source, and shell requirements before execution.'],
    ['csv', 'CSV', '表のデータをカンマなどで区切って保存するテキスト形式だよ。表計算アプリやテキストエディターで開けるよ。文字コードや区切り文字によっては、読み込み時の指定が必要だよ。', 'Tabular data stored as delimited text. Open it in a spreadsheet or text editor. Import settings may be needed for the encoding and delimiter.'],
    ['json', 'JSON', '名前と値の組み合わせや配列でデータを表すテキスト形式だよ。アプリの設定やデータの受け渡しによく使われるよ。テキストエディターで読めるけれど、編集するときは記号の対応に気をつけてね。', 'A text format for structured data, often used for settings and data exchange. Read it in a text editor and preserve its syntax when editing.'],
    ['xml', 'XML', 'タグでデータの構造を表すテキスト形式だよ。文書や設定、データ交換などに使われるよ。テキストエディターやXML対応アプリで開けるよ。', 'A text format that uses tags to describe structured data. It is used for documents, settings, and data exchange. Open it in a text editor or XML-aware app.'],
    ['yaml yml', 'YAML', '字下げなどを使ってデータの構造を表すテキスト形式だよ。設定ファイルによく使われるよ。テキストエディターで開けるよ。字下げにも意味があるので、編集するときは揃えてね。', 'A structured text format often used for configuration. Open it in a text editor. Indentation affects its meaning, so preserve it when editing.'],
    ['toml', 'TOML', '設定を読みやすく書くためのテキスト形式だよ。項目名と値、セクションなどで構成されるよ。テキストエディターで開いて、使うアプリの設定ルールに沿って編集してね。', 'A text configuration format organized into keys, values, and tables. Open it in a text editor and follow the application’s configuration rules.'],
    ['ini', 'INI', '項目名と値、セクションで設定を保存するテキスト形式だよ。アプリごとに書き方が少し違うこともあるよ。テキストエディターで読んで、編集前には元の設定を控えておくと安心だよ。', 'A text configuration format using sections and key-value pairs. Details vary by app. Read it in a text editor and keep a copy before changing settings.'],
    ['db', 'Database', 'データベースによく使われる拡張子だよ。SQLiteなど、実際の保存形式は作成したアプリによって変わるよ。作成元のアプリや、形式に対応したデータベース閲覧ツールで開いてね。', 'An extension used by several database formats, including SQLite. The actual format depends on the app that created it. Use that app or a compatible database viewer.'],
    ['sqlite sqlite3', 'SQLite database', 'SQLiteで管理するデータベースファイルだよ。表や検索に必要な情報などが入っているよ。SQLite対応の閲覧ツールで開けるよ。アプリが使用中のものを直接編集するときは気をつけてね。', 'A SQLite database containing tables and related information. Open it in a SQLite-compatible viewer. Take care when editing a database used by another app.'],
    ['log', 'Log', 'アプリやシステムの動作記録によく使われるファイルだよ。多くはテキストエディターで読めるよ。形式はアプリによって違うよ。共有するときは個人情報などが含まれていないか確認してね。', 'A file commonly used for application or system activity records. Many logs are readable in a text editor, though formats vary. Check for personal information before sharing.'],
    ['bak', 'Backup', '元のファイルの予備コピーによく付けられる拡張子だよ。中の形式は作成したアプリによって変わるよ。復元するときは、そのアプリの手順を確認してね。', 'An extension commonly used for backup copies. The underlying format varies. Follow the creating application’s instructions when restoring it.'],
    ['ttf', 'TrueType font', '文字の形や表示に必要な情報を入れたフォントファイルだよ。OSのフォント表示・管理機能で確認できるよ。インストールすると対応アプリで使えるけれど、配布や商用利用の条件も確認してね。', 'A TrueType font containing glyphs and font information. Preview or install it with your operating system’s font tools. Check its license before redistribution or commercial use.'],
    ['otf', 'OpenType font', '文字の形や組版の情報を保存するOpenTypeフォントだよ。OSのフォント管理機能で確認・インストールできるよ。使える文字や組版機能、利用条件はフォントごとに違うよ。', 'An OpenType font containing glyphs and typography information. Preview or install it with system font tools. Character coverage, features, and license terms vary.'],
    ['woff', 'Web Open Font Format', 'Webページで使うためのフォント形式だよ。通常はWebサイトのCSSから読み込んで表示するよ。デスクトップ用フォントとしてのインストールには対応していない環境もあるよ。', 'A font format designed for websites, usually loaded through CSS. Desktop installation support varies by operating system.'],
    ['woff2', 'Web Open Font Format 2', 'Web向けフォントを効率よく圧縮した形式だよ。WebサイトのCSSから読み込んで使うよ。元のフォントと同じように、利用や配布のライセンスを確認してね。', 'A compressed web font format loaded through website CSS. Check the font’s license for usage and redistribution terms.'],
    ['epub', 'EPUB', '電子書籍の形式だよ。画面や文字サイズに合わせて文章の配置が変わる本などに使われるよ。EPUB対応の読書アプリで開けるよ。保護された本は指定のアプリが必要なこともあるよ。', 'An ebook format often used for text that adapts to screen and font size. Open it with an EPUB reader. Protected books may require a specific app.'],
    ['mobi', 'Mobipocket ebook', '電子書籍に使われてきた形式だよ。古いKindle向けのファイルなどで見かけるよ。MOBI対応の読書アプリで開いてね。端末やサービスによっては対応していないこともあるよ。', 'An ebook format found in older Kindle and Mobipocket files. Use a MOBI-compatible reader. Device and service support varies.'],
    ['stl', 'STL', '物体の表面を三角形の集まりで表す3Dモデル形式だよ。3Dプリントによく使われるよ。対応する3Dビューアーやスライサーで開いて、印刷前には大きさや形を確認してね。', 'A 3D surface mesh format widely used in 3D printing. Open it in a compatible 3D viewer or slicer and check scale and geometry before printing.'],
    ['obj', 'Wavefront OBJ', '3Dモデルの形状などを保存する形式だよ。素材情報のMTLファイルや画像が別に付いてくることもあるよ。関連ファイルを揃えて、対応する3Dアプリで読み込んでね。', 'A 3D geometry format that may rely on separate MTL material files and texture images. Keep related files together and import it into a compatible 3D app.'],
    ['fbx', 'FBX', '3Dモデルやアニメーションなどの受け渡しに使われる形式だよ。対応する3D制作アプリやゲームエンジンで読み込めるよ。アプリによって再現できる情報には違いがあるよ。', 'A format for exchanging 3D models and animation. Import it into compatible 3D software or a game engine. Supported features vary between apps.'],
    ['blend', 'Blender project', 'Blenderの制作データだよ。3Dモデルや素材、アニメーションなどを保存できるよ。Blenderで開いてね。画像などを外部ファイルとして参照している場合は、それらも必要だよ。', 'A Blender project containing scenes, models, materials, and animation. Open it in Blender. Externally referenced assets may also be required.'],
    ['safetensors', 'Safetensors', 'AIモデルの重みなど、テンソルという数値データを保存する形式だよ。画像生成モデルや言語モデルなどで使われるよ。対応するAIアプリで読み込んでね。モデルの種類や構成が合う必要があり、このファイルだけでは動かないこともあるよ。', 'A format for storing tensors such as AI model weights. Load it with a compatible AI app. Model architecture and configuration must match, and other files may be required.'],
    ['gguf', 'GGUF', 'AIモデルの重みとメタデータをまとめて保存する形式だよ。llama.cppなどでの推論に使われるよ。量子化されたモデルも扱えるけれど、必要なメモリーや対応モデルは実行アプリによって変わるよ。', 'A format containing AI model tensors and metadata, used for inference by tools such as llama.cpp. It supports quantized models. Memory needs and model support depend on the runtime.'],
];

const formats = new Map(entries.flatMap(([extensions, title, ja, en]) =>
    extensions.split(' ').map(extension => [extension, { title, ja, en }])));

export function getFileExtensionInfo(name, language = 'en') {
    const lowerName = name.toLowerCase();
    const extension = ['tar.gz', 'tar.xz'].find(value => lowerName.endsWith(`.${value}`)) || fileExtension(name);
    const format = formats.get(extension);
    return {
        extension,
        title: format?.title,
        description: format?.[language.toLowerCase().startsWith('ja') ? 'ja' : 'en'],
    };
}
