import { getListDocumentDeliveryAttemptsQueryKey, useListDocumentDeliveryAttempts } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";

const labels: Record<string, string> = {
  queued: "Email queued",
  sending: "Email sending",
  accepted: "Provider accepted · delivery unconfirmed",
  delivered: "Email delivered",
  failed: "Email failed",
  unknown: "Email result unknown · check provider",
};

export function DeliveryStatus({ deliveryType, recordId }: {
  deliveryType: "quote" | "invoice" | "email_reply";
  recordId: number;
}) {
  const query = useListDocumentDeliveryAttempts(
    { deliveryType, recordId },
    { query: { queryKey: getListDocumentDeliveryAttemptsQueryKey({ deliveryType, recordId }), enabled: recordId > 0 } },
  );
  const latest = query.data?.[query.data.length - 1];
  if (query.isLoading || !latest) return null;
  const variant = latest.status === "delivered" ? "default"
    : latest.status === "failed" || latest.status === "unknown" ? "destructive"
      : "outline";
  return <div className="space-y-1" data-testid={`${deliveryType}-delivery-status-${recordId}`}>
    <Badge variant={variant}>{labels[latest.status] ?? latest.status}</Badge>
    {latest.error && <p className="max-w-xl text-xs text-destructive">{latest.error}</p>}
  </div>;
}
