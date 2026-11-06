import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";

export type PasskeyRegistrationOptions = {
  challenge: string;
  rpId: string;
  userId: string;
  userName: string;
  userDisplayName: string;
  excludeCredentialIds: string[];
  timeoutMs: number;
};

export type PasskeyAssertionOptions = {
  challenge: string;
  rpId: string;
  timeoutMs: number;
};

function bufferFrom(bytes: Uint8Array) {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function encode(buffer: ArrayBuffer) {
  return bytesToBase64Url(new Uint8Array(buffer));
}

export function passkeyErrorMessage(caught: unknown) {
  if (caught instanceof DOMException && caught.name === "NotAllowedError") {
    return "Passkey request was cancelled.";
  }
  return caught instanceof Error ? caught.message : "Passkey request failed.";
}

export async function createOperatorPasskey(options: PasskeyRegistrationOptions, nickname: string) {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Nidus", id: options.rpId },
      user: {
        id: bufferFrom(base64UrlToBytes(options.userId)),
        name: options.userName,
        displayName: options.userDisplayName,
      },
      challenge: bufferFrom(base64UrlToBytes(options.challenge)),
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
      },
      attestation: "none",
      timeout: options.timeoutMs,
      excludeCredentials: options.excludeCredentialIds.map((id) => ({
        type: "public-key" as const,
        id: bufferFrom(base64UrlToBytes(id)),
      })),
      extensions: { credProps: true },
    },
  })) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error("Passkey was not created.");
  }
  const response = credential.response as AuthenticatorAttestationResponse;
  const extensions = credential.getClientExtensionResults() as { credProps?: { rk?: boolean } };
  const transports = typeof response.getTransports === "function" ? response.getTransports() : [];
  return {
    clientDataJSON: encode(response.clientDataJSON),
    attestationObject: encode(response.attestationObject),
    nickname,
    transports,
    discoverable: extensions.credProps?.rk,
  };
}

export async function getOperatorPasskey(options: PasskeyAssertionOptions) {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: bufferFrom(base64UrlToBytes(options.challenge)),
      rpId: options.rpId,
      timeout: options.timeoutMs,
      userVerification: "required",
    },
  })) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error("Passkey sign-in was cancelled.");
  }
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    credentialId: credential.id,
    clientDataJSON: encode(response.clientDataJSON),
    authenticatorData: encode(response.authenticatorData),
    signature: encode(response.signature),
  };
}

/** The same ceremonies serve company users; these names read better outside the operator console. */
export const createPasskey = createOperatorPasskey;
export const getPasskey = getOperatorPasskey;

export function passkeysSupported() {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}
