import app from '../hono/hono';
import result from '../model/result';
import userContext from '../security/user-context';
import attUploadService from '../service/att-upload-service';

// 附件直传 R2（分片上传），三个步骤：
//   POST /att/upload/init     { filename, size, mimeType }  -> { uploadKey, key, chunkSize }
//   POST /att/upload/part     二进制 body，分片序号放请求头 x-part-number，uploadKey 放 x-upload-key
//   POST /att/upload/complete { uploadKey }                 -> { key, filename, size, mimeType }（发信时用的附件引用）
//   POST /att/upload/abort    { uploadKey }                 -> 取消上传
// 全部接口都要登录（和发信接口一样的 JWT 校验），不然谁都能往你的 R2 里塞 100MB。
app.post('/att/upload/init', async (c) => {
	const data = await attUploadService.initUpload(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/att/upload/part', async (c) => {
	const uploadKey = c.req.header('x-upload-key');
	const partNumber = c.req.header('x-part-number');
	const body = await c.req.arrayBuffer();
	const data = await attUploadService.uploadPart(c, uploadKey, partNumber, body, userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/att/upload/complete', async (c) => {
	const { uploadKey } = await c.req.json();
	const data = await attUploadService.completeUpload(c, uploadKey, userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/att/upload/abort', async (c) => {
	const { uploadKey } = await c.req.json();
	await attUploadService.abortUpload(c, uploadKey, userContext.getUserId(c));
	return c.json(result.ok());
});
