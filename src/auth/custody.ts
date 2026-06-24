// Custodied Hotstuff signer for OAuth mode.
//
// ExchangeClient only needs a wallet-like object with address + signTypedData.
// Instead of holding a private key locally, this wallet asks the OAuth issuer
// to sign the exact typed data payload via POST /sign.

export interface CustodiedWallet {
  address: `0x${string}`;
  signTypedData: (typedData: unknown) => Promise<`0x${string}`>;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function asHexAddress(address: string): `0x${string}` {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new Error("OAuth token agent claim must be a 0x-prefixed address");
  }
  return address as `0x${string}`;
}

function asHexSignature(signature: unknown): `0x${string}` {
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]+$/.test(signature)) {
    throw new Error("OAuth signer response did not include a hex signature");
  }
  return signature as `0x${string}`;
}

export function createCustodiedWallet(args: {
  agentAddress: string;
  agentId: string;
  accessToken: string;
  issuerUrl: string;
}): CustodiedWallet {
  const issuerUrl = trimTrailingSlash(args.issuerUrl);
  const signHost = (() => {
    try {
      return new URL(issuerUrl).host;
    } catch {
      return issuerUrl;
    }
  })();

  return {
    address: asHexAddress(args.agentAddress),

    async signTypedData(typedData: unknown): Promise<`0x${string}`> {
      // The OAuth server owns the signing key. The access token authorizes this
      // specific agentId to sign the exchange payload on the user's behalf.
      const primaryType =
        typeof typedData === "object" && typedData && "primaryType" in typedData
          ? String((typedData as { primaryType: unknown }).primaryType)
          : "unknown";
      console.log(
        `[custody] POST /sign → ${signHost} | agent: ${args.agentAddress} | primaryType: ${primaryType}`
      );

      const res = await fetch(`${issuerUrl}/sign`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${args.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          agentId: args.agentId,
          typedData,
        }),
      });

      console.log(`[custody] /sign response: ${res.status} ${res.statusText}`);

      const text = await res.text();
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        body = text;
      }

      if (!res.ok) {
        const detail =
          typeof body === "object" && body && "message" in body
            ? String((body as { message: unknown }).message)
            : text;
        throw new Error(`OAuth signer failed (${res.status}): ${detail || res.statusText}`);
      }

      // Support both { signature } and raw string responses to keep this proxy
      // tolerant while the OAuth server contract settles.
      if (typeof body === "object" && body && "signature" in body) {
        return asHexSignature((body as { signature: unknown }).signature);
      }

      return asHexSignature(body);
    },
  };
}
