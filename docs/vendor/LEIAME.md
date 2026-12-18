# Bibliotecas de terceiros

## Firebase JS SDK 13.2.0 (modular), só app, auth e firestore

| Arquivo | Origem no pacote npm `firebase@13.2.0` | SHA-256 (já com o ajuste abaixo) |
|---|---|---|
| `firebase-13.2.0/firebase-app.js` | `firebase-app.js` | `55b1168a4116436b26c56a87fec434fdda8f9378afa635362f8847113859baa4` |
| `firebase-13.2.0/firebase-auth.js` | `firebase-auth.js` | `3a5f68e53e9187b80a4c205dc523bfe8507f2a94c4ef6304d9160336f516322c` |
| `firebase-13.2.0/firebase-firestore.js` | `firebase-firestore.js` | `6c49b103476714edb91b825ae412b9a5bcca800c88344b5cfd6b441875a2b438` |

- Publicado em 02/11/2026. Licença **Apache-2.0** (cabeçalho `@license` em cada arquivo).
- São os módulos ES prontos para navegador que o pacote traz. Único ajuste: o
  import `https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js` foi trocado
  por `./firebase-app.js`, para o site não depender de CDN.
- Só são baixados quando `docs/conta-config.js` está preenchido.

Para atualizar:

```bash
npm pack firebase@<versão>
tar xzf firebase-<versão>.tgz
for m in app auth firestore; do
  sed "s#https://www.gstatic.com/firebasejs/<versão>/firebase-app.js#./firebase-app.js#g" \
    package/firebase-$m.js > docs/vendor/firebase-<versão>/firebase-$m.js
done
```

Depois troque a versão em `docs/js/firebase.js` e em `docs/sw.js` e atualize
esta tabela.

## PDF.js 6.4.299 (Mozilla), leitura de PDF em "Meus estudos"

| Arquivo | Origem no pacote npm `pdfjs-dist@6.4.299` | SHA-256 |
|---|---|---|
| `pdfjs-6.4.299/pdf.min.mjs` | `build/pdf.min.mjs` | `57456c8e0c81e46be31174b499ef77f2b9f5ee46d04412ba627320a36755d4c2` |
| `pdfjs-6.4.299/pdf.worker.min.mjs` | `build/pdf.worker.min.mjs` | `9536359f1b8367850d485731ca1d5e45c159a7b7a0912325e539937aa21ceb18` |
| `pdfjs-6.4.299/LICENSE` | `LICENSE` | |

- Publicado em 03/10/2026. Licença **Apache-2.0** (arquivo `LICENSE` ao lado).
- Sem ajustes. Só é baixado quando a pessoa escolhe um PDF em "Meus estudos";
  o arquivo é lido no próprio navegador e não vai para servidor nenhum.

Para atualizar:

```bash
npm pack pdfjs-dist@<versão>
tar xzf pdfjs-dist-<versão>.tgz
mkdir -p docs/vendor/pdfjs-<versão>
cp package/build/pdf.min.mjs package/build/pdf.worker.min.mjs package/LICENSE docs/vendor/pdfjs-<versão>/
```

Depois troque a versão em `docs/js/estudos-importar.js` e atualize esta tabela.

## qrcode-generator 1.4.4 (Kazuhiko Arase), QR code do cartaz e do cartão

| Arquivo | Origem no pacote npm `qrcode-generator@1.4.4` | SHA-256 |
|---|---|---|
| `qrcode-generator-1.4.4/qrcode.js` | `qrcode.js` | `18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780` |

- Publicado em 18/09/2019. Licença **MIT** (aviso no cabeçalho do arquivo).
  Repositório: https://github.com/kazuhikoarase/qrcode-generator
- Sem ajustes. Gera o QR code no próprio navegador, sem chamar serviço externo.
  Usado em "Divulgar" (cartaz A4) e no cartão de cada oportunidade.
- "QR Code" é marca registrada da DENSO WAVE INCORPORATED.
