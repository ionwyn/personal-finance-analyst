import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

/** For tests only: a passkey made of plain code, which can also misbehave on request. */

const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
/** A CBOR text or byte string shorter than 256 bytes. */
const cborString = (major: 0x60 | 0x40, data: Buffer) =>
  Buffer.concat([
    Buffer.from(data.length < 24 ? [major + data.length] : [major + 24, data.length]),
    data,
  ]);
const cborText = (text: string) => cborString(0x60, Buffer.from(text));

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_NEW_KEY = 0x40;

type Behaviour = {
  origin: string;
  /** False skips the face, fingerprint or passcode check. */
  verifyUser?: boolean;
};

export class SoftwarePasskey {
  private readonly keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  private readonly id = randomBytes(16);

  private authenticatorData(domain: string, flags: number, rest = Buffer.alloc(0)) {
    return Buffer.concat([sha256(domain), Buffer.from([flags]), Buffer.alloc(4), rest]);
  }

  private clientData(type: "create" | "get", challenge: string, origin: string) {
    return Buffer.from(
      JSON.stringify({ type: `webauthn.${type}`, challenge, origin, crossOrigin: false })
    );
  }

  /** Answers a registration request. */
  create(
    options: { challenge: string; rp: { id?: string } },
    { origin, verifyUser = true }: Behaviour
  ) {
    const { x, y } = this.keys.publicKey.export({ format: "jwk" });
    const publicKey = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
      Buffer.from(x!, "base64url"),
      Buffer.from([0x22, 0x58, 0x20]),
      Buffer.from(y!, "base64url"),
    ]);
    const authenticatorData = this.authenticatorData(
      options.rp.id!,
      USER_PRESENT | HAS_NEW_KEY | (verifyUser ? USER_VERIFIED : 0),
      Buffer.concat([Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, publicKey])
    );
    const attestation = Buffer.concat([
      Buffer.from([0xa3]),
      ...[cborText("fmt"), cborText("none"), cborText("attStmt"), Buffer.from([0xa0])],
      ...[cborText("authData"), cborString(0x40, authenticatorData)],
    ]);
    return this.answer({
      clientDataJSON: base64url(this.clientData("create", options.challenge, origin)),
      attestationObject: base64url(attestation),
      transports: ["internal"],
    });
  }

  /** Answers a sign-in request. */
  get(options: { challenge: string; rpId?: string }, { origin, verifyUser = true }: Behaviour) {
    const clientData = this.clientData("get", options.challenge, origin);
    const authenticatorData = this.authenticatorData(
      options.rpId!,
      USER_PRESENT | (verifyUser ? USER_VERIFIED : 0)
    );
    const signature = sign(
      "sha256",
      Buffer.concat([authenticatorData, sha256(clientData)]),
      this.keys.privateKey
    );
    return this.answer({
      clientDataJSON: base64url(clientData),
      authenticatorData: base64url(authenticatorData),
      signature: base64url(signature),
    });
  }

  private answer(response: object) {
    const id = base64url(this.id);
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response };
  }
}
