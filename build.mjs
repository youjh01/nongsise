// app.template.html + data/prices.json → index.html (데이터를 넣은 단일 파일)
// 실행: node build.mjs
import { readFile, writeFile } from 'node:fs/promises';
const tpl = await readFile(new URL('./app.template.html', import.meta.url), 'utf8');
const data = await readFile(new URL('./data/prices.json', import.meta.url), 'utf8');
await writeFile(new URL('./index.html', import.meta.url), tpl.replace('__DATA__', data.trim()));
console.log('index.html 생성 완료');
