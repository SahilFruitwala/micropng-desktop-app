import sharp from 'sharp';

const MAX_WIDTH = 1920;

export interface CompressionOptions {
  format?: string;
  level?: 'best' | 'mid' | 'low' | 'lossless';
  targetSize?: number;
  speed?: 'fast' | 'normal';
  width?: number;
  height?: number;
  fit?: keyof sharp.FitEnum;
}

export async function compressImage(
  buffer: Buffer,
  options: CompressionOptions
): Promise<{ buffer: Buffer; format: string }> {
  const {
    format,
    level = 'mid',
    targetSize,
    speed = 'normal',
    width,
    height,
    fit = 'cover',
  } = options;

  let pipeline = sharp(buffer, { failOnError: false });
  const metadata = await pipeline.metadata();

  let targetFormat = (format || metadata.format || 'jpeg').toLowerCase();
  if (targetFormat === 'jpg') targetFormat = 'jpeg';

  pipeline.rotate();

  const shouldResize = (width && !isNaN(width)) || (height && !isNaN(height));

  if (shouldResize) {
    pipeline.resize({
      width: width,
      height: height,
      fit: fit,
      withoutEnlargement: false,
    });
  } else if (metadata.width && metadata.width > MAX_WIDTH) {
    pipeline.resize({ width: MAX_WIDTH, withoutEnlargement: true, fit: 'inside' });
  }

  const compressBuffer = async (quality: number, isFast: boolean = false) => {
    const pipe = pipeline.clone();
    const currentSpeed: 'fast' | 'normal' = isFast ? 'fast' : speed;

    switch (targetFormat) {
      case 'jpeg':
        if (level === 'lossless' || currentSpeed === 'fast') {
          pipe.jpeg({ quality: 100, mozjpeg: false, chromaSubsampling: '4:4:4' });
        } else {
          pipe.jpeg({
            quality: quality,
            mozjpeg: true,
            chromaSubsampling: '4:2:0',
            trellisQuantisation: true,
            overshootDeringing: true,
            optimizeScans: true,
            quantisationTable: 3,
          });
        }
        break;
      case 'png':
        if (quality === 100 || level === 'lossless' || currentSpeed === 'fast') {
          pipe.png({
            quality: 100,
            palette: false,
            compressionLevel: currentSpeed === 'fast' ? 0 : 9,
            adaptiveFiltering: true,
          });
        } else {
          const colors = Math.max(2, Math.floor((quality / 100) * 256));
          pipe.png({
            quality: quality,
            palette: true,
            colors: colors,
            compressionLevel: currentSpeed === 'fast' ? 0 : 9,
            adaptiveFiltering: false,
          });
        }
        break;
      case 'webp':
        if (level === 'lossless') {
          pipe.webp({ lossless: true, quality: 100, effort: currentSpeed === 'fast' ? 0 : 6 });
        } else {
          pipe.webp({
            quality: quality,
            effort: currentSpeed === 'fast' ? 0 : 6,
            smartSubsample: true,
            lossless: false,
          });
        }
        break;
      case 'avif':
        pipe.avif({
          quality: Math.min(quality, 85),
          effort: currentSpeed === 'fast' ? 0 : 5,
          chromaSubsampling: '4:2:0',
        });
        break;
      default:
        pipe.toFormat('webp', { quality: quality, effort: currentSpeed === 'fast' ? 0 : 6 });
        break;
    }
    return await pipe.toBuffer();
  };

  let processedBuffer: Buffer;

  if (targetSize) {
    let minQ = 1;
    let maxQ = 100;
    let bestQ = 0;
    let minSizeQ = 1;
    let minSizeVal = Infinity;

    while (minQ <= maxQ) {
      const midQ = Math.floor((minQ + maxQ) / 2);
      const buf = await compressBuffer(midQ, true);
      const size = buf.length;

      if (size < minSizeVal) {
        minSizeVal = size;
        minSizeQ = midQ;
      }

      if (size <= targetSize) {
        bestQ = midQ;
        minQ = midQ + 1;
      } else {
        maxQ = midQ - 1;
      }
    }

    const finalQ = bestQ || minSizeQ;
    processedBuffer = await compressBuffer(finalQ, false);
  } else {
    let quality = 75;
    if (level === 'best') quality = 90;
    if (level === 'low') quality = 40;
    if (level === 'lossless') quality = 100;

    processedBuffer = await compressBuffer(quality);
  }

  return { buffer: processedBuffer, format: targetFormat };
}
