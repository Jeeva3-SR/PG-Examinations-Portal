const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');

const s3 = new S3Client({
  region: process.env.AWS_REGION || 'ap-southeast-2',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const BUCKET = process.env.S3_BUCKET_NAME;

function objectKey(entryId, field) {
  const fieldMap = {
    cegRegularStatus: 'ceg-regular',
    cegArrearStatus: 'ceg-arrear',
    mitRegularStatus: 'mit-regular',
    mitArrearStatus: 'mit-arrear',
  };
  return `student-inputs/${entryId}/${fieldMap[field] || field}.xlsx`;
}

/**
 * Local development fallback: when no S3 bucket/credentials are configured,
 * student lists are kept on disk under backend/uploads/ so the whole flow
 * (upload -> seating generation) can be run and tested without AWS.
 */
const fs = require('fs');
const path = require('path');
const LOCAL_ROOT = process.env.LOCAL_UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
const isPlaceholder = (v) => !v || /^your[-_]/i.test(String(v));
const useLocalStorage = () => process.env.STORAGE_DRIVER === 'local'
  || isPlaceholder(BUCKET) || isPlaceholder(process.env.AWS_ACCESS_KEY_ID) || isPlaceholder(process.env.AWS_SECRET_ACCESS_KEY);
const localPath = (key) => path.join(LOCAL_ROOT, key);

async function uploadFile(entryId, field, fileBuffer) {
  const key = objectKey(entryId, field);
  if (useLocalStorage()) {
    fs.mkdirSync(path.dirname(localPath(key)), { recursive: true });
    fs.writeFileSync(localPath(key), fileBuffer);
    return key;
  }
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: fileBuffer,
    ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  return key;
}

async function getFileStream(entryId, field) {
  const key = objectKey(entryId, field);
  const { Body } = await s3.send(new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
  }));
  return Body;
}

async function getFileBuffer(entryId, field) {
  if (useLocalStorage()) {
    return fs.readFileSync(localPath(objectKey(entryId, field)));
  }
  const stream = await getFileStream(entryId, field);
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

module.exports = { uploadFile, getFileStream, getFileBuffer, objectKey, useLocalStorage };