import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// Keep the table token or restaurant slug visible, even when the host fills a phone-width line.
export function MenuLinkField({ id, label, url }: { id: string; label: string; url: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={url}
        readOnly
        rows={3}
        className="min-h-11 resize-none wrap-anywhere"
        onFocus={(event) => event.target.select()}
      />
    </div>
  );
}
