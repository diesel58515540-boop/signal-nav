window.SN_MANUAL = (() => {
  const MANUAL_HTML = `
    <div class="card manual-sec">
      <h3>1. 画面とアイコンの見方</h3>
      <ul>
        <li><span class="dot dot-green"></span><span class="dot dot-yellow"></span><span class="dot dot-red"></span><b>緑・黄・赤の丸</b>：定周期信号のリアルタイム予想色</li>
        <li><span class="dot dot-actuated"></span><b>紫の丸</b>：半感応（センサー式）信号</li>
        <li><span class="dot dot-queue"></span><b>青(列待)</b>：信号は青でも前の車列が捌けるまで待つ予想</li>
        <li><b>金枠の丸／★</b>：ウォッチ登録した重要交差点（地図に常時バッジ表示）</li>
        <li><b>上部ダークバー</b>：最速予想ルートと合計信号待ち秒数を常時表示</li>
      </ul>
    </div>

    <div class="card manual-sec">
      <h3>2. 毎朝の基本ステップ</h3>
      <ol>
        <li><b>「設定・保存」タブ</b>で職場や自宅を検索または地図タップし、<b>「よく使う場所」へ保存</b>します。</li>
        <li>出発前に開くと、現在地（GPS）から目的地までの最大3ルートと信号待ち込み所要時間を比較します。</li>
        <li>帰宅時は「ルート」タブの<b>「現在地 ⇔ 目的地」</b>またはプリセットから1タップで切替できます。</li>
        <li>スマホではパネル上部のグレーのバーをタップすると、<b>地図広く／標準／全画面</b>に切替できます。</li>
      </ol>
    </div>

    <div class="card manual-sec">
      <h3>3. 信号機の精度を上げるコツ</h3>
      <p>初期状態では位置のみ実データで、周期は仮値（周期120秒／青50秒）です。よく引っかかる3〜5交差点だけ調整すると精度が大きく上がります。</p>
      <ol>
        <li>地図上の丸アイコンをタップしてポップアップを開きます。</li>
        <li>上部のタブで<b>「定周期」</b>か<b>「半感応（センサー）」</b>を選びます。</li>
        <li>定周期は実際に青になった瞬間に<b>「今、青になった！」</b>を押すと位相ズレが補正・保存されます。</li>
        <li>「詳細パラメータを編集」で周期・青時間・混雑度、半感応の主道路青時間等を調整できます。</li>
      </ol>
    </div>

    <div class="card manual-sec">
      <h3>4. 読み込み範囲と高速キャッシュ</h3>
      <ul>
        <li>起動時は事前キャッシュ（<code>signals_cache.json</code>）から通勤圏の信号機を<b>通信ゼロで即表示</b>します。</li>
        <li>範囲外へ出た場合も、現在地・目的地・ルート沿いの約2.7km四方メッシュを自動で連続取得し、30日間端末に記憶します。</li>
        <li>新設信号を追加したい場合は「設定・保存」タブの<b>「表示範囲を強制再取得」</b>または<b>「地図で信号追加」</b>を使います。</li>
      </ul>
    </div>

    <div class="card manual-sec">
      <h3>5. iPhoneでのデータ保護（重要）</h3>
      <ul>
        <li>iPhoneはSafari本体と「ホーム画面に追加したアプリ」で保存領域が別々です。<b>ホーム画面アイコンから起動した側</b>で登録・補正を行ってください。</li>
        <li>補正が済んだら「設定・保存」タブの<b>「ファイルに保存」</b>からiCloud DriveへJSONをバックアップしておくと安心です。</li>
      </ul>
    </div>

    <div class="manual-warn">
      <b>安全上の注意：</b>運転中の画面操作・注視は危険であり道路交通法違反となります。必ず出発前の確認や完全停車中の操作に限定してください。
    </div>
  `;

  function render(containerId = "manualContainer") {
    const el = document.getElementById(containerId);
    if (!el) return false;
    el.innerHTML = MANUAL_HTML;
    return true;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => render("manualContainer"));
  } else {
    render("manualContainer");
  }

  return { render };
})();