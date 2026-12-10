// Pure onboarding boundary. No network, persistence or AI activation.
export type OnboardingInput = { website: string; phone: string; email: string };
export type BusinessProfileDraft = {
  name?: string; services?: string[]; serviceAreas?: string[];
  openingHours?: string; accreditations?: string[];
  sourceUrls: string[];
};
export function validateOnboarding(input: OnboardingInput) {
  const email = input.email.trim();
  const phone = input.phone.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address");
  if (!/^\+?[\d ()-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15) throw new Error("Enter a valid telephone number");
  let website: string | null = null;
  if (input.website.trim()) {
    const raw = input.website.trim();
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : "https://" + raw);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port || !url.hostname.includes(".")) throw new Error("Enter a public business website");
    url.hash = "";
    website = url.href;
  }
  return { website, phone, email, mode: website ? "website" as const : "manual" as const };
}
export function createOnboardingDraft(input: OnboardingInput) {
  return {
    contact: validateOnboarding(input),
    profile: { sourceUrls: [] } as BusinessProfileDraft,
    pricing: null, vat: null, bookingRules: null,
    emailVerified: false, phoneVerified: false,
    status: "needs_review" as const,
    liveCallsEnabled: false, liveEmailEnabled: false,
  };
}
// Website fetching must be implemented server-side with DNS/IP and redirect
// validation, bounded response sizes/timeouts, and untrusted-content isolation.
// This client validation is NOT an SSRF security boundary.
