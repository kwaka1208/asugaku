// 画面で作った文字のデータを、ファイルとして保存させる
export function downloadText(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // すぐに消すと、ブラウザによっては保存が始まらないので、少し待つ
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
