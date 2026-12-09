import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { 
  useListContacts, 
  ListContactsType,
  useCreateContact,
  useGetContact,
  useUpdateContact,
  useDeleteContact,
  useListJobs,
  useListQuotes,
  useListInvoices,
  useListCalls,
  ContactInputType,
  ContactUpdateType
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Search, Mail, Phone, MapPin, Briefcase, Plus, Trash2, Clock, CheckCircle, XCircle, ExternalLink, RefreshCw, Users } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { formatCurrency } from "@/lib/utils";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";

const emailStatusConfig = {
  pending: { label: "Pending", icon: Clock, className: "text-amber-600 bg-amber-50 border-amber-200" },
  sent:    { label: "Provider accepted", icon: CheckCircle, className: "text-green-600 bg-green-50 border-green-200" },
  dismissed: { label: "Dismissed", icon: XCircle, className: "text-slate-500 bg-slate-50 border-slate-200" },
};

type ContactSite = {
  id: number;
  name: string;
  addressStreet: string | null;
  city: string | null;
  region: string | null;
  postcode: string | null;
  country: string | null;
  phone: string | null;
  notes: string | null;
  source: string;
};

function ContactSitesTab({ contactId, active }: { contactId: number; active: boolean }) {
  const [sites, setSites] = useState<ContactSite[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const { toast } = useToast();

  const loadSites = async () => {
    if (!active) return;
    setLoading(true);
    try {
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const response = await fetch(base + "/api/contacts/" + contactId + "/sites");
      if (!response.ok) throw new Error("Could not load sites");
      setSites(await response.json());
    } catch (error) {
      toast({
        title: "Could not load customer sites",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSites();
  }, [contactId, active]);

  const addSite = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setAdding(true);
    try {
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const response = await fetch(base + "/api/contacts/" + contactId + "/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.get("siteName"),
          addressStreet: data.get("siteStreet"),
          city: data.get("siteCity"),
          region: data.get("siteRegion"),
          postcode: data.get("sitePostcode"),
          country: data.get("siteCountry"),
          phone: data.get("sitePhone"),
          notes: data.get("siteNotes"),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not add site");
      event.currentTarget.reset();
      toast({ title: "Site added" });
      await loadSites();
    } catch (error) {
      toast({
        title: "Could not add site",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setAdding(false);
    }
  };

  const deleteSite = async (siteId: number) => {
    if (!confirm("Delete this customer site?")) return;
    try {
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const response = await fetch(
        base + "/api/contacts/" + contactId + "/sites/" + siteId,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error("Could not delete site");
      setSites((current) => current.filter((site) => site.id !== siteId));
      toast({ title: "Site deleted" });
    } catch (error) {
      toast({
        title: "Could not delete site",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={addSite} className="rounded-lg border p-4 space-y-3 bg-muted/20">
        <div>
          <p className="text-sm font-semibold">Add customer site</p>
          <p className="text-xs text-muted-foreground">
            Store separate job locations for landlords, commercial clients and repeat customers.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Input name="siteName" placeholder="Site name" required />
          <Input name="sitePhone" placeholder="Site phone (optional)" />
          <Input name="siteStreet" placeholder="Street address" />
          <Input name="siteCity" placeholder="Town / city" />
          <Input name="siteRegion" placeholder="County / region" />
          <Input name="sitePostcode" placeholder="Postcode" />
          <Input name="siteCountry" placeholder="Country" defaultValue="United Kingdom" />
        </div>
        <Textarea name="siteNotes" placeholder="Site notes (optional)" className="min-h-20" />
        <Button type="submit" size="sm" disabled={adding} className="gap-2">
          <Plus size={14} /> {adding ? "Adding…" : "Add site"}
        </Button>
      </form>

      {loading ? (
        <div className="py-8 text-center text-sm text-muted-foreground">Loading sites…</div>
      ) : sites.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted-foreground">
          No customer sites yet.
        </div>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {sites.map((site) => {
            const address = [
              site.addressStreet,
              site.city,
              site.region,
              site.postcode,
              site.country,
            ].filter(Boolean).join(", ");
            return (
              <div key={site.id} className="rounded-lg border p-3 flex gap-3">
                <MapPin size={17} className="text-primary mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold">{site.name}</p>
                    {site.source === "tradify" && (
                      <Badge variant="outline" className="text-[10px]">Tradify</Badge>
                    )}
                  </div>
                  {address && <p className="text-xs text-muted-foreground mt-1">{address}</p>}
                  {site.phone && <p className="text-xs text-muted-foreground mt-1">{site.phone}</p>}
                  {site.notes && <p className="text-xs mt-2 whitespace-pre-wrap">{site.notes}</p>}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => void deleteSite(site.id)}
                  aria-label={"Delete " + site.name}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ContactDetailDialog({ 
  id, 
  open, 
  onOpenChange 
}: { 
  id: number; 
  open: boolean; 
  onOpenChange: (open: boolean) => void 
}) {
  const { data: contact, isLoading } = useGetContact(id, {
    query: { enabled: open && !!id, queryKey: ['/api/contacts', id] }
  });
  
  const updateContact = useUpdateContact();
  const deleteContact = useDeleteContact();
  const { data: allJobs = [] } = useListJobs();
  const { data: allQuotes = [] } = useListQuotes();
  const { data: allInvoices = [] } = useListInvoices();
  const { data: allCalls = [] } = useListCalls();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    updateContact.mutate({
      id,
      data: {
        name: fd.get("name") as string,
        phone: fd.get("phone") as string,
        email: fd.get("email") as string,
        address: fd.get("address") as string,
        type: fd.get("type") as ContactUpdateType,
        notes: fd.get("notes") as string,
      }
    }, {
      onSuccess: () => {
        onOpenChange(false);
        queryClient.invalidateQueries({ queryKey: ['/api/contacts'] });
        toast({ title: "Contact updated" });
      }
    });
  };

  const handleDelete = () => {
    if (confirm("Delete this contact?")) {
      deleteContact.mutate({ id }, {
        onSuccess: () => {
          onOpenChange(false);
          queryClient.invalidateQueries({ queryKey: ['/api/contacts'] });
          toast({ title: "Contact deleted" });
        }
      });
    }
  };

  const handleOpenThread = (threadId: number) => {
    onOpenChange(false);
    navigate(`/email-inbox?thread=${threadId}`);
  };

  const emailThreads = contact?.emailThreads ?? [];
  const jobIds = new Set(allJobs.filter((job) => job.contactId === id).map((job) => job.id));
  const linkedJobs = allJobs.filter((job) => job.contactId === id);
  const quoteIds = new Set(allQuotes.filter((quote) => quote.contactId === id || (typeof quote.jobId === "number" && jobIds.has(quote.jobId))).map((quote) => quote.id));
  const linkedQuotes = allQuotes.filter((quote) => quoteIds.has(quote.id));
  const linkedInvoices = allInvoices.filter((invoice) =>
    invoice.contactId === id ||
    (typeof invoice.jobId === "number" && jobIds.has(invoice.jobId)) ||
    (typeof invoice.quoteId === "number" && quoteIds.has(invoice.quoteId)),
  );
  const linkedCalls = allCalls.filter((call) => call.contactId === id || (typeof call.jobId === "number" && jobIds.has(call.jobId)));
  const activity = [
    ...linkedJobs.map((job) => ({ key: `job-${job.id}`, date: job.createdAt, title: `Job created · ${job.title}`, detail: `${job.status.replaceAll("_", " ")} · ${job.address || "Site address not recorded"}`, href: `/jobs/${job.id}` })),
    ...linkedQuotes.map((quote) => ({ key: `quote-${quote.id}`, date: quote.createdAt, title: `Quote · ${quote.title}`, detail: `${(quote.status ?? "draft").replaceAll("_", " ")} · ${formatCurrency(quote.totalIncVat ?? quote.grandTotal)}`, href: `/quotes?quoteId=${quote.id}` })),
    ...linkedInvoices.map((invoice) => ({ key: `invoice-${invoice.id}`, date: invoice.createdAt, title: `Invoice · ${invoice.invoiceNumber}`, detail: `${invoice.status} · ${formatCurrency(invoice.total)}`, href: `/invoices?invoiceId=${invoice.id}` })),
    ...linkedCalls.map((call) => ({ key: `call-${call.id}`, date: call.createdAt, title: `Call · ${call.callerName || call.callerPhone}`, detail: call.outcome || call.status, href: `/calls/${call.id}` })),
    ...emailThreads.map((thread) => ({ key: `email-${thread.id}`, date: thread.createdAt, title: `Email · ${thread.subject}`, detail: emailStatusConfig[thread.status as keyof typeof emailStatusConfig]?.label ?? thread.status, href: `/email-inbox?thread=${thread.id}` })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 30);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{contact?.name ?? "Contact"}</DialogTitle>
        </DialogHeader>
        {isLoading || !contact ? (
          <div className="p-4 text-center">Loading...</div>
        ) : (
          <Tabs defaultValue="details" className="mt-2">
            <div className="mb-4 flex flex-wrap gap-2">
              <Button size="sm" className="min-h-11" onClick={() => { onOpenChange(false); navigate(`/jobs?create=1&contactId=${id}`); }}>New Job</Button>
              <Button size="sm" variant="outline" className="min-h-11" onClick={() => { onOpenChange(false); navigate(`/quotes?contactId=${id}`); }}>New Quote</Button>
              <Button size="sm" variant="outline" className="min-h-11" onClick={() => { onOpenChange(false); navigate(`/invoices?contactId=${id}`); }}>New Invoice</Button>
            </div>
            <TabsList className="mb-4 flex h-auto w-full justify-start gap-1 overflow-x-auto">
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="sites">Sites</TabsTrigger>
              <TabsTrigger value="work">Jobs & documents</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
              <TabsTrigger value="emails">
                Emails
                {emailThreads.length > 0 && (
                  <span className="ml-1.5 text-xs bg-primary/10 text-primary rounded-full px-1.5 py-0.5 font-medium">
                    {emailThreads.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            {/* ── Details tab ── */}
            <TabsContent value="details">
              <form onSubmit={handleUpdate} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" name="name" defaultValue={contact.name} required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone</Label>
                    <Input id="phone" name="phone" defaultValue={contact.phone} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="type">Type</Label>
                    <Select name="type" defaultValue={contact.type}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="lead">Lead</SelectItem>
                        <SelectItem value="customer">Customer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" name="email" type="email" defaultValue={contact.email || ""} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="address">Address</Label>
                  <Input id="address" name="address" defaultValue={contact.address || ""} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="notes">Notes</Label>
                  <Textarea id="notes" name="notes" defaultValue={contact.notes || ""} />
                </div>
                <DialogFooter className="pt-4 flex justify-between sm:justify-between">
                  <Button type="button" variant="destructive" onClick={handleDelete} className="gap-2">
                    <Trash2 size={16} /> Delete
                  </Button>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                    <Button type="submit" disabled={updateContact.isPending}>
                      {updateContact.isPending ? "Saving..." : "Save Changes"}
                    </Button>
                  </div>
                </DialogFooter>
              </form>
            </TabsContent>

            {/* ── Sites tab ── */}
            <TabsContent value="sites">
              <ContactSitesTab contactId={id} active={open} />
            </TabsContent>

            <TabsContent value="work">
              <div className="max-h-[55vh] space-y-5 overflow-y-auto pr-1">
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Jobs</h3>
                  {linkedJobs.length ? <div className="space-y-2">{linkedJobs.map((job) => <button key={job.id} onClick={() => { onOpenChange(false); navigate(`/jobs/${job.id}`); }} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:border-primary/40"><span><strong className="block text-sm">{job.title}</strong><span className="text-xs text-muted-foreground">{job.status.replaceAll("_", " ")} · {job.address || "No site address"}</span></span><ExternalLink size={15} className="shrink-0 text-primary" /></button>)}</div> : <p className="text-sm text-muted-foreground">No jobs are linked to this customer.</p>}
                </section>
                <section>
                  <h3 className="mb-2 text-sm font-semibold">Quotes and invoices</h3>
                  <div className="space-y-2">
                    {linkedQuotes.map((quote) => <button key={`quote-${quote.id}`} onClick={() => { onOpenChange(false); navigate(`/quotes?quoteId=${quote.id}`); }} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:border-primary/40"><span><strong className="block text-sm">{quote.title}</strong><span className="text-xs text-muted-foreground">Quote Q-{quote.id} · {(quote.status ?? "draft").replaceAll("_", " ")} · {formatCurrency(quote.totalIncVat ?? quote.grandTotal)}</span></span><ExternalLink size={15} className="shrink-0 text-primary" /></button>)}
                    {linkedInvoices.map((invoice) => <button key={`invoice-${invoice.id}`} onClick={() => { onOpenChange(false); navigate(`/invoices?invoiceId=${invoice.id}`); }} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:border-primary/40"><span><strong className="block text-sm">{invoice.invoiceNumber}</strong><span className="text-xs text-muted-foreground">Invoice · {invoice.status} · {formatCurrency(invoice.total)}</span></span><ExternalLink size={15} className="shrink-0 text-primary" /></button>)}
                    {!linkedQuotes.length && !linkedInvoices.length && <p className="text-sm text-muted-foreground">No quotes or invoices are linked to this customer.</p>}
                  </div>
                </section>
              </div>
            </TabsContent>

            <TabsContent value="activity">
              {activity.length ? <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">{activity.map((item) => <button key={item.key} onClick={() => { onOpenChange(false); navigate(item.href); }} className="flex min-h-14 w-full items-start justify-between gap-3 rounded-lg border p-3 text-left hover:border-primary/40"><span><strong className="block text-sm">{item.title}</strong><span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span><span className="mt-1 block text-[11px] text-muted-foreground">{format(new Date(item.date), "MMM d, yyyy · h:mm a")}</span></span><ExternalLink size={15} className="mt-1 shrink-0 text-primary" /></button>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">No linked job, quote, invoice, call or email activity has been recorded.</p>}
            </TabsContent>

            {/* ── Emails tab ── */}
            <TabsContent value="emails">
              {emailThreads.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                  <Mail size={32} className="mb-3 opacity-30" />
                  <p className="text-sm">No email threads linked to this contact yet.</p>
                  <p className="text-xs mt-1">Emails from this contact will appear here automatically.</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {emailThreads.map((thread) => {
                    const cfg = emailStatusConfig[thread.status as keyof typeof emailStatusConfig];
                    const StatusIcon = cfg?.icon ?? Clock;
                    return (
                      <button
                        key={thread.id}
                        onClick={() => handleOpenThread(thread.id)}
                        className="w-full text-left flex items-center gap-3 p-3 rounded-lg border bg-card hover:bg-muted/50 transition-colors group"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm text-secondary truncate">{thread.subject}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {format(new Date(thread.createdAt), "MMM d, yyyy")}
                          </p>
                        </div>
                        <div className={`flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${cfg?.className ?? ""}`}>
                          <StatusIcon size={11} />
                          {cfg?.label ?? thread.status}
                        </div>
                        <ExternalLink size={14} className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Contacts() {
  const [typeFilter, setTypeFilter] = useState<ListContactsType | "all">("all");
  const [search, setSearch] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const { data: contacts = [], isLoading, isError, refetch } = useListContacts(
    typeFilter !== "all" ? { type: typeFilter } : {}
  );
  const createContact = useCreateContact();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const normalizedSearch = search.trim().toLowerCase();
  const filteredContacts = contacts.filter(contact =>
    contact.name.toLowerCase().includes(normalizedSearch) ||
    contact.phone.toLowerCase().includes(normalizedSearch) ||
    (contact.email && contact.email.toLowerCase().includes(normalizedSearch)) ||
    (contact.address && contact.address.toLowerCase().includes(normalizedSearch))
  );

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createContact.mutate({
      data: {
        name: fd.get("name") as string,
        phone: fd.get("phone") as string,
        email: fd.get("email") as string,
        address: fd.get("address") as string,
        type: fd.get("type") as ContactInputType,
        notes: fd.get("notes") as string,
      }
    }, {
      onSuccess: () => {
        setIsCreateOpen(false);
        queryClient.invalidateQueries({ queryKey: ['/api/contacts'] });
        toast({ title: "Contact created successfully" });
      }
    });
  };

  return (
    <div className="flex min-h-[100dvh] flex-1 flex-col bg-background">
      <div className="shrink-0 border-b border-border bg-background/90 px-4 py-5 sm:px-6 sm:py-6">
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-primary">Customer book</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Contacts</h1>
            <p className="mt-1 text-sm text-muted-foreground">Find the right customer record, then pick up where the last job left off.</p>
          </div>
          
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            <DialogTrigger asChild>
              <Button className="min-h-11 w-full gap-2 sm:w-auto"><Plus size={16} /> Add contact</Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>New Contact</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4 pt-4">
                <div className="space-y-2">
                  <Label htmlFor="new-name">Name</Label>
                  <Input id="new-name" name="name" required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="new-phone">Phone</Label>
                    <Input id="new-phone" name="phone" required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="new-type">Type</Label>
                    <Select name="type" defaultValue="lead">
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="lead">Lead</SelectItem>
                        <SelectItem value="customer">Customer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new-email">Email (Optional)</Label>
                  <Input id="new-email" name="email" type="email" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new-address">Address (Optional)</Label>
                  <Input id="new-address" name="address" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new-notes">Notes (Optional)</Label>
                  <Textarea id="new-notes" name="notes" />
                </div>
                <DialogFooter className="pt-4">
                  <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={createContact.isPending}>
                    {createContact.isPending ? "Saving..." : "Create Contact"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Search name, phone, email or address" 
              aria-label="Search contacts"
              className="min-h-11 border-border bg-card pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-3 gap-2 sm:flex">
            {(['all', 'lead', 'customer'] as const).map((t) => (
              <Button 
                key={t}
                variant={typeFilter === t ? "default" : "outline"}
                className={`min-h-11 capitalize ${typeFilter === t ? "" : "bg-card"}`}
                onClick={() => setTypeFilter(t)}
                size="sm"
              >
                {t === "all" ? "Everyone" : `${t}s`}
              </Button>
            ))}
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2"><Users size={14} className="text-primary" />{isLoading ? "Loading records" : `${filteredContacts.length} ${filteredContacts.length === 1 ? "record" : "records"}`}</span>
          <span className="hidden sm:inline">Select a record to view details, sites and email history</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-muted/15 px-4 py-4 pb-24 sm:px-6 sm:py-6">
        <div className="mx-auto max-w-7xl">
          {isError ? (
            <div className="flex flex-col items-start gap-4 border border-destructive/25 bg-destructive/5 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">Contacts could not be loaded</p>
                <p className="mt-1 text-sm text-muted-foreground">Your customer records are unchanged. Try loading them again.</p>
              </div>
              <Button variant="outline" className="min-h-11 gap-2" onClick={() => void refetch()}><RefreshCw size={15} />Retry</Button>
            </div>
          ) : (
          <>
          <div className="space-y-3 md:hidden">
            {isLoading ? Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="animate-pulse border border-border bg-card p-4">
                <div className="h-4 w-2/5 rounded bg-muted" />
                <div className="mt-3 h-3 w-3/5 rounded bg-muted/70" />
                <div className="mt-2 h-3 w-4/5 rounded bg-muted/60" />
              </div>
            )) : filteredContacts.length === 0 ? (
              <div className="border border-dashed border-border bg-card/60 px-5 py-12 text-center">
                <Users className="mx-auto text-primary/70" size={24} />
                <p className="mt-3 font-semibold">{normalizedSearch ? "No matching contacts" : "No contacts in this view"}</p>
                <p className="mt-1 text-sm text-muted-foreground">{normalizedSearch ? "Try a different name, phone number, email or address." : "Add a customer or lead to start building your records."}</p>
                {!normalizedSearch && <Button className="mt-4 min-h-11 gap-2" onClick={() => setIsCreateOpen(true)}><Plus size={15} />Add contact</Button>}
              </div>
            ) : filteredContacts.map((contact) => (
              <button key={contact.id} type="button" onClick={() => setEditingId(contact.id)} className="w-full border border-border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-card/90" data-testid={`card-contact-${contact.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 font-semibold text-primary">{contact.name.charAt(0).toUpperCase()}</div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{contact.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Added {format(new Date(contact.createdAt), "MMM yyyy")}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className={contact.type === "customer" ? "shrink-0 border-primary/20 bg-primary/10 text-primary" : "shrink-0"}>{contact.type}</Badge>
                </div>
                <div className="mt-4 grid gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                  <span className="flex min-w-0 items-center gap-2"><Phone size={14} className="shrink-0 text-primary" /><span className="truncate font-mono">{contact.phone}</span></span>
                  {contact.email && <span className="flex min-w-0 items-center gap-2"><Mail size={14} className="shrink-0 text-primary" /><span className="truncate">{contact.email}</span></span>}
                  {contact.address && <span className="flex min-w-0 items-center gap-2"><MapPin size={14} className="shrink-0 text-primary" /><span className="truncate">{contact.address}</span></span>}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Briefcase size={14} className="text-primary" /><strong className="text-foreground">{contact.totalJobs || 0}</strong> jobs</span>
                  <span className="font-mono text-sm font-semibold text-foreground">{formatCurrency(contact.totalSpent || 0)}</span>
                </div>
              </button>
            ))}
          </div>
          <div className="hidden overflow-hidden border border-border bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>Contact</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Contact Info</TableHead>
                <TableHead>History</TableHead>
                <TableHead className="text-right">Total Spent</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                    Loading customer records…
                  </TableCell>
                </TableRow>
              ) : filteredContacts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                    {normalizedSearch ? "No matching contacts. Try a different search." : "No contacts in this view yet."}
                  </TableCell>
                </TableRow>
              ) : (
                filteredContacts.map((contact) => (
                  <TableRow 
                    key={contact.id} 
                    className="cursor-pointer transition-colors hover:bg-muted/40"
                    onClick={() => setEditingId(contact.id)}
                  >
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold">
                          {contact.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="flex flex-col">
                          <span className="font-bold text-foreground">{contact.name}</span>
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            Added {format(new Date(contact.createdAt), "MMM yyyy")}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={contact.type === 'customer' ? 'border-primary/20 bg-primary/10 text-primary' : ''}>
                        {contact.type}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                        <div className="flex items-center gap-2"><Phone size={14} /> <span className="font-mono text-xs">{contact.phone}</span></div>
                        {contact.email && <div className="flex items-center gap-2"><Mail size={14} /> <span>{contact.email}</span></div>}
                        {contact.address && <div className="flex items-center gap-2"><MapPin size={14} /> <span>{contact.address}</span></div>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-sm">
                        <Briefcase size={16} className="text-primary"/>
                        <span className="font-bold">{contact.totalJobs || 0}</span> jobs
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-bold text-foreground">
                      {formatCurrency(contact.totalSpent || 0)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
          </>
          )}
      </div>
      </div>

      {editingId && (
        <ContactDetailDialog 
          id={editingId} 
          open={!!editingId} 
          onOpenChange={(open) => !open && setEditingId(null)} 
        />
      )}
    </div>
  );
}
