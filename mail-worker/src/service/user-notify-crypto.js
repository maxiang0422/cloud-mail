// Bark / NotifyMe 加密推送共用的 AES-CBC（WebCrypto，Workers 和 Node 都有）。
// 两边官方文档都是 AES/CBC + PKCS7 填充（文档里写 PKCS5Padding，16 字节分组下和 PKCS7 是一回事），
// 密钥 16/24/32 字节对应 AES-128/192/256；每条消息用一个新的随机 IV，
// IV 随密文一起发给服务器（Bark 是 iv 参数，NotifyMe 是 JSON 里的 iv 字段），
// 服务器和推送通道都看不到明文，只有手机上的 App 能解开。

const ASCII_IV_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function aesKeyByteLength(key) {
	return new TextEncoder().encode(key || '').length;
}

// 密钥必须是 16、24 或 32 个 UTF-8 字节（中文按 3 字节算，注意不是字符数）。
export function isValidAesKey(key) {
	const len = aesKeyByteLength(key);
	return len === 16 || len === 24 || len === 32;
}

// 随机 IV：16 个可打印 ASCII 字符，正好 16 字节，直接当字符串传给服务器。
export function randomAsciiIv(length = 16) {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return [...bytes].map(b => ASCII_IV_CHARS[b % ASCII_IV_CHARS.length]).join('');
}

function base64Encode(bytes) {
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function base64Decode(b64) {
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

async function importAesKey(key) {
	const keyBytes = new TextEncoder().encode(key);
	return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
}

export async function encryptAesCbcBase64(key, iv, plaintext) {
	const cryptoKey = await importAesKey(key);
	const data = await crypto.subtle.encrypt(
		{ name: 'AES-CBC', iv: new TextEncoder().encode(iv) },
		cryptoKey,
		new TextEncoder().encode(plaintext)
	);
	return base64Encode(new Uint8Array(data));
}

// 只给单测用：验证加密结果能用同一把密钥解回来。
export async function decryptAesCbcBase64(key, iv, ciphertextB64) {
	const cryptoKey = await importAesKey(key);
	const data = await crypto.subtle.decrypt(
		{ name: 'AES-CBC', iv: new TextEncoder().encode(iv) },
		cryptoKey,
		base64Decode(ciphertextB64)
	);
	return new TextDecoder().decode(data);
}
