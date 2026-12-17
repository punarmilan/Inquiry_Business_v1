const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');

const readSrc = (relPath) => fs.readFileSync(path.join(__dirname, '../src', relPath), 'utf8');

function loadMediaUrlHelper() {
  const { outputText } = ts.transpileModule(readSrc('utils/mediaUrl.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    URL,
  });
  return mod.exports.optimizeCloudinaryUrl;
}

test('optimizeCloudinaryUrl injects f_auto,q_auto and bounded width for Cloudinary URLs', () => {
  const optimizeCloudinaryUrl = loadMediaUrlHelper();

  const raw = 'https://res.cloudinary.com/demo/image/upload/v1730000000/inquiryexperts/offers/hero.png';
  assert.equal(
    optimizeCloudinaryUrl(raw, { width: 720 }),
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_720/v1730000000/inquiryexperts/offers/hero.png'
  );

  // Without width, applies format & quality auto only.
  assert.equal(
    optimizeCloudinaryUrl(raw),
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v1730000000/inquiryexperts/offers/hero.png'
  );

  // Width clamping between 64 and 1440.
  assert.equal(
    optimizeCloudinaryUrl(raw, { width: 12 }),
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_64/v1730000000/inquiryexperts/offers/hero.png'
  );
  assert.equal(
    optimizeCloudinaryUrl(raw, { width: 4000 }),
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_1440/v1730000000/inquiryexperts/offers/hero.png'
  );
});

test('optimizeCloudinaryUrl preserves existing transforms, signed URLs, data URIs, and non-Cloudinary URLs', () => {
  const optimizeCloudinaryUrl = loadMediaUrlHelper();

  const alreadyTransformed = 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_500/v1730000000/sample.jpg';
  assert.equal(optimizeCloudinaryUrl(alreadyTransformed, { width: 720 }), alreadyTransformed);

  const signed = 'https://res.cloudinary.com/demo/image/upload/s--AbCdEf12--/v1730000000/private.png';
  assert.equal(optimizeCloudinaryUrl(signed, { width: 720 }), signed);

  const dataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  assert.equal(optimizeCloudinaryUrl(dataUri, { width: 720 }), dataUri);

  const external = 'https://cdn.example.com/images/offer.png';
  assert.equal(optimizeCloudinaryUrl(external, { width: 720 }), external);

  const nonHttps = 'http://res.cloudinary.com/demo/image/upload/v1730000000/sample.png';
  assert.equal(optimizeCloudinaryUrl(nonHttps, { width: 720 }), nonHttps);

  assert.equal(optimizeCloudinaryUrl(null, { width: 720 }), '');
  assert.equal(optimizeCloudinaryUrl('', { width: 720 }), '');
});

test('mobile image components wire optimizeCloudinaryUrl for offer, avatar, announcement, preview, and template images', () => {
  const avatarSource = readSrc('components/Avatar.tsx');
  const modalSource = readSrc('components/AnnouncementModal.tsx');
  const offerCardSource = readSrc('components/OfferCard.tsx');
  const previewSource = readSrc('components/ImagePreviewModal.tsx');
  const designerSource = readSrc('components/OfferCardDesigner.tsx');

  assert.match(avatarSource, /optimizeCloudinaryUrl\(/);
  assert.match(modalSource, /optimizeCloudinaryUrl\(announcement\.imageUrl,\s*\{\s*width:\s*960\s*\}\)/);
  assert.match(offerCardSource, /optimizeCloudinaryUrl\(heroPhotoUrl,\s*\{\s*width:\s*960\s*\}\)/);
  assert.match(offerCardSource, /optimizeCloudinaryUrl\(discoveryPhoto,\s*\{\s*width:\s*320\s*\}\)/);
  assert.match(offerCardSource, /optimizeCloudinaryUrl\(discoveryPhoto,\s*\{\s*width:\s*720\s*\}\)/);
  assert.match(previewSource, /optimizeCloudinaryUrl\(uri,\s*\{\s*width:\s*1440\s*\}\)/);
  assert.match(designerSource, /optimizeCloudinaryUrl\(template\.previewUrl,\s*\{\s*width:\s*480\s*\}\)/);
});
