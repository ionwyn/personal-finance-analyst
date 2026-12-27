import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

import type { PushAddress } from "./push";

/** For tests only: a browser with notifications on, which can read what it's sent (RFC 8291). */
export class SoftwareBrowser {
  private readonly pair = createECDH("prime256v1");
  private readonly publicKey = this.pair.generateKeys();
  private readonly secret = randomBytes(16);
  readonly address: PushAddress = {
    endpoint: `https://web.push.apple.com/${randomBytes(12).toString("hex")}`,
    p256dh: this.publicKey.toString("base64url"),
    auth: this.secret.toString("base64url"),
  };

  read(body: Uint8Array): { title: string; body: string; url: string; tag?: string } {
    const message = Buffer.from(body);
    const salt = message.subarray(0, 16);
    const keyEnd = 21 + message[20];
    const senderKey = message.subarray(21, keyEnd);
    const sealed = message.subarray(keyEnd, -16);
    const derive = (key: Buffer, from: Buffer, info: string | Buffer, length: number) =>
      Buffer.from(hkdfSync("sha256", key, from, info, length));

    const about = Buffer.concat([Buffer.from("WebPush: info\0"), this.publicKey, senderKey]);
    const shared = derive(this.pair.computeSecret(senderKey), this.secret, about, 32);
    const key = derive(shared, salt, "Content-Encoding: aes128gcm\0", 16);
    const nonce = derive(shared, salt, "Content-Encoding: nonce\0", 12);
    const decipher = createDecipheriv("aes-128-gcm", key, nonce, { authTagLength: 16 });
    decipher.setAuthTag(message.subarray(-16));
    const padded = Buffer.concat([decipher.update(sealed), decipher.final()]);
    return JSON.parse(padded.subarray(0, padded.lastIndexOf(2)).toString());
  }
}
