type Method = "email" | "phone";
interface Receipt {
  address: string;
  challengeId: string;
  retryAt: number;
  expiresAt: number;
  notice: string;
}

// One instance per open dialog. Never persist a code or a Turnstile token.
export class RegistrationReceipts {
  private readonly latest: Partial<Record<Method, Receipt>> = {};

  save(method: Method, address: string, result: {
    challengeId: string; retryAfter: number; expiresIn: number;
  }, notice: string, now = Date.now()) {
    this.latest[method] = {
      address, challengeId: result.challengeId, notice,
      retryAt: now + result.retryAfter * 1000,
      expiresAt: now + result.expiresIn * 1000,
    };
  }

  get(method: Method, address: string, now = Date.now()) {
    const receipt = this.latest[method];
    if (!receipt || receipt.address !== address) return;
    if (now >= receipt.expiresAt) {
      delete this.latest[method];
      return;
    }
    return {
      challengeId: receipt.challengeId, notice: receipt.notice,
      remaining: Math.max(0, Math.ceil((receipt.retryAt - now) / 1000)),
    };
  }
}
