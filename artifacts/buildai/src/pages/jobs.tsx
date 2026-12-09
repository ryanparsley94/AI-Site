import { useEffect, useMemo, useState } from "react";
import {
  useListJobs,
  useCreateJob,
  useGetJob,
  useUpdateJob,
  useDeleteJob,
  useListQuotes,
  useUpdateQuote,
  useListInvoices,
  useListContacts,
  JobInputStatus,
  JobUpdateStatus,
  getListQuotesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  Calendar, Plus, MapPin, Search, Clock, DollarSign,
  ListFilter, Trash2, FileText, Receipt, Link2, RefreshCw, Wrench
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { JobProgressStrip } from "@/components/jobs/job-progress-strip";
import { Link } from "wouter";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardFooter, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { formatCurrency } from "@/lib/utils";

const jobStatusConfig = {
  pending_confirmation: { label: "Pending confirmation", color: "border-amber-300/25 bg-amber-300/10 text-amber-200" },
  scheduled: { label: "Scheduled", color: "border-primary/20 bg-primary/10 text-primary" },
  in_progress: { label: "In progress", color: "border-sky-300/25 bg-sky-300/10 text-sky-200" },
  completed: { label: "Completed", color: "border-emerald-300/25 bg-emerald-300/10 text-emerald-200" },
  cancelled: { label: "Cancelled", color: "border-rose-300/25 bg-rose-300/10 text-rose-200" },
};

const invoiceStatusConfig = {
  draft: { label: "Draft", color: "bg-slate-100 text-slate-700" },
  sent: { label: "Sent", color: "bg-blue-100 text-blue-700" },
  paid: { label: "Paid", color: "bg-green-100 text-green-700" },
};

// ── Financials section inside edit dialog ────────────────────────────────────

function JobFinancials({ jobId }: { jobId: number }) {
  const { data: linkedQuotes = [], isLoading: loadingQuotes } = useListQuotes({ jobId });
  const { data: invoices = [], isLoading: loadingInvoices } = useListInvoices({ jobId });
  const { data: allQuotes = [] } = useListQuotes();
  const updateQuote = useUpdateQuote();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [showPicker, setShowPicker] = useState(false);
  const [quoteSearch, setQuoteSearch] = useState("");

  const linkedQuote = linkedQuotes[0] ?? null;

  const unlinkedQuotes = allQuotes.filter(q => !q.jobId);
  const filteredUnlinked = unlinkedQuotes.filter(q =>
    q.title.toLowerCase().includes(quoteSearch.toLowerCase())
  );

  const linkQuote = (quoteId: number) => {
    updateQuote.mutate({ id: quoteId, data: { jobId } }, {
      onSuccess: () => {
        toast({ title: "Quote linked to job" });
        queryClient.invalidateQueries({ queryKey: getListQuotesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListQuotesQueryKey({ jobId }) });
        setShowPicker(false);
        setQuoteSearch("");
      },
      onError: () => {
        toast({ title: "Failed to link quote", variant: "destructive" });
      }
    });
  };

  const unlinkQuote = (quoteId: number) => {
    updateQuote.mutate({ id: quoteId, data: { jobId: null } }, {
      onSuccess: () => {
        toast({ title: "Quote unlinked" });
        queryClient.invalidateQueries({ queryKey: getListQuotesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListQuotesQueryKey({ jobId }) });
      }
    });
  };

  if (loadingQuotes || loadingInvoices) {
    return <div className="text-sm text-muted-foreground py-2">Loading financials...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Linked quote */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold text-secondary flex items-center gap-1.5">
            <FileText className="h-4 w-4" /> Linked Quote
          </h4>
          {!linkedQuote && (
            <Button variant="outline" size="sm" className="gap-1 h-7 text-xs" onClick={() => setShowPicker(!showPicker)}>
              <Link2 className="h-3 w-3" /> Link a Quote
            </Button>
          )}
        </div>

        {showPicker && (
          <div className="border rounded-md p-3 space-y-2 bg-muted/20">
            <Input
              placeholder="Search unlinked quotes..."
              value={quoteSearch}
              onChange={e => setQuoteSearch(e.target.value)}
              className="h-8 text-sm"
            />
            <div className="max-h-36 overflow-auto divide-y">
              {filteredUnlinked.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2 text-center">No unlinked quotes found.</p>
              ) : filteredUnlinked.map(q => (
                <button
                  key={q.id}
                  type="button"
                  className="w-full text-left px-2 py-2 text-sm hover:bg-muted transition-colors"
                  onClick={() => linkQuote(q.id)}
                >
                  <div className="font-medium">{q.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {q.totalIncVat !== null && q.totalIncVat !== undefined
                      ? `${formatCurrency(q.totalIncVat)} inc. VAT`
                      : formatCurrency(q.grandTotal)}
                    · {(q.materials as unknown[]).length} items
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {linkedQuote ? (
          <div className="bg-muted/30 rounded-md p-3 border flex items-start justify-between gap-3">
            <div>
              <p className="font-medium text-sm">{linkedQuote.title}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {(linkedQuote.materials as unknown[]).length} materials ·
                {linkedQuote.totalIncVat !== null && linkedQuote.totalIncVat !== undefined ? (
                  <> <span className="font-semibold text-secondary">{formatCurrency(linkedQuote.totalIncVat)}</span> inc. VAT</>
                ) : (
                  <> {formatCurrency(linkedQuote.grandTotal)} (ex-VAT)</>
                )}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs text-muted-foreground hover:text-destructive shrink-0"
              onClick={() => unlinkQuote(linkedQuote.id)}
            >
              Unlink
            </Button>
          </div>
        ) : (
          !showPicker && (
            <p className="text-xs text-muted-foreground italic">No quote linked to this job.</p>
          )
        )}
      </div>

      <Separator />

      {/* Invoices */}
      <div>
        <h4 className="text-sm font-semibold text-secondary flex items-center gap-1.5 mb-2">
          <Receipt className="h-4 w-4" /> Invoices
        </h4>
        {invoices.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">No invoices for this job yet.</p>
        ) : (
          <div className="space-y-2">
            {invoices.map(inv => {
              const cfg = invoiceStatusConfig[inv.status as keyof typeof invoiceStatusConfig] ?? invoiceStatusConfig.draft;
              return (
                <div key={inv.id} className="flex items-center justify-between bg-muted/30 rounded-md px-3 py-2 border">
                  <div>
                    <p className="font-mono text-sm font-semibold">{inv.invoiceNumber}</p>
                    <p className="text-xs text-muted-foreground">Due {inv.dueDate}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-sm text-secondary">{formatCurrency(inv.total)}</p>
                    <Badge variant="outline" className={`${cfg.color} border-0 text-[10px] mt-0.5`}>{cfg.label}</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Job edit dialog ──────────────────────────────────────────────────────────

function JobEditDialog({
  id,
  open,
  onOpenChange
}: {
  id: number;
  open: boolean;
  onOpenChange: (open: boolean) => void
}) {
  const { data: job, isLoading } = useGetJob(id, {
    query: { enabled: open && !!id, queryKey: ['/api/jobs', id] }
  });

  const { data: progressInvoices = [] } = useListInvoices({ jobId: id });
  const updateJob = useUpdateJob();
  const deleteJob = useDeleteJob();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    updateJob.mutate({
      id,
      data: {
        title: fd.get("title") as string,
        contactName: fd.get("contactName") as string,
        contactPhone: fd.get("contactPhone") as string,
        assignedEngineer: (fd.get("assignedEngineer") as string).trim() || null,
        serviceType: fd.get("serviceType") as string,
        address: fd.get("address") as string,
        scheduledAt: fd.get("scheduledAt") as string,
        estimatedDuration: Number(fd.get("estimatedDuration")),
        estimatedValue: Number(fd.get("estimatedValue")),
        status: fd.get("status") as JobUpdateStatus
      }
    }, {
      onSuccess: () => {
        onOpenChange(false);
        queryClient.invalidateQueries({ queryKey: ['/api/jobs'] });
        toast({ title: "Job updated" });
      }
    });
  };

  const handleDelete = () => {
    if (confirm("Delete this job?")) {
      deleteJob.mutate({ id }, {
        onSuccess: () => {
          onOpenChange(false);
          queryClient.invalidateQueries({ queryKey: ['/api/jobs'] });
          toast({ title: "Job deleted" });
        }
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Job #{id}</DialogTitle>
        </DialogHeader>
        {isLoading || !job ? (
          <div className="p-4 text-center">Loading...</div>
        ) : (
          <div className="space-y-6 pt-4">
            <JobProgressStrip jobStatus={job.status} invoiceStatuses={progressInvoices.map(invoice => invoice.status)} />
            <form id={`job-edit-${id}`} onSubmit={handleUpdate} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="edit-title">Job Title</Label>
                  <Input id="edit-title" name="title" defaultValue={job.title} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-status">Status</Label>
                  <Select name="status" defaultValue={job.status}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending_confirmation">Pending Confirmation</SelectItem>
                      <SelectItem value="scheduled">Scheduled</SelectItem>
                      <SelectItem value="in_progress">In Progress</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                      <SelectItem value="cancelled">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-serviceType">Service Type</Label>
                  <Input id="edit-serviceType" name="serviceType" defaultValue={job.serviceType} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-contactName">Customer Name</Label>
                  <Input id="edit-contactName" name="contactName" defaultValue={job.contactName} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-contactPhone">Phone</Label>
                  <Input id="edit-contactPhone" name="contactPhone" defaultValue={job.contactPhone} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-assignedEngineer">Assigned engineer</Label>
                  <Input id="edit-assignedEngineer" name="assignedEngineer" defaultValue={job.assignedEngineer || ""} placeholder="Engineer name" />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="edit-address">Address</Label>
                  <Input id="edit-address" name="address" defaultValue={job.address || ""} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-scheduledAt">Date & Time</Label>
                  <Input id="edit-scheduledAt" name="scheduledAt" type="datetime-local" defaultValue={new Date(job.scheduledAt).toISOString().slice(0,16)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-estimatedDuration">Est. Duration (min)</Label>
                  <Input id="edit-estimatedDuration" name="estimatedDuration" type="number" defaultValue={job.estimatedDuration || 0} />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="edit-estimatedValue">Estimated Value (£)</Label>
                  <Input id="edit-estimatedValue" name="estimatedValue" type="number" defaultValue={job.estimatedValue || 0} />
                </div>
              </div>
            </form>

            <Separator />

            {/* Financials */}
            <div>
              <h3 className="font-bold text-sm text-secondary mb-3 uppercase tracking-wider">Financials</h3>
              <JobFinancials jobId={id} />
            </div>

            <DialogFooter className="flex justify-between sm:justify-between pt-2">
              <Button type="button" variant="destructive" onClick={handleDelete} className="gap-2">
                <Trash2 size={16} /> Delete
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                <Button type="submit" form={`job-edit-${id}`} disabled={updateJob.isPending}>
                  {updateJob.isPending ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function Jobs() {
  const { data: jobs = [], isLoading, isError, refetch } = useListJobs();
  const { data: contacts = [] } = useListContacts();
  const createJob = useCreateJob();
  const updateJob = useUpdateJob();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const requestedContactId = (() => {
    const value = Number(new URLSearchParams(window.location.search).get("contactId"));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  })();
  const [isCreateOpen, setIsCreateOpen] = useState(() => new URLSearchParams(window.location.search).get("create") === "1");
  const [selectedContactId, setSelectedContactId] = useState<number | null>(requestedContactId);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const closeCreate = () => {
    setIsCreateOpen(false);
    setSelectedContactId(null);
    setCustomerName("");
    setCustomerPhone("");
    setSiteAddress("");
    if (new URLSearchParams(window.location.search).has("create")) window.history.replaceState({}, "", window.location.pathname);
  };
  const selectedContact = contacts.find((contact) => contact.id === selectedContactId);
  useEffect(() => {
    if (!isCreateOpen || !selectedContact) return;
    setCustomerName(selectedContact.name);
    setCustomerPhone(selectedContact.phone);
    setSiteAddress(selectedContact.address ?? "");
  }, [isCreateOpen, selectedContact]);

  const filteredJobs = jobs.filter(j =>
    j.title.toLowerCase().includes(search.toLowerCase()) ||
    j.contactName.toLowerCase().includes(search.toLowerCase()) ||
    (j.address || "").toLowerCase().includes(search.toLowerCase()) ||
    j.serviceType.toLowerCase().includes(search.toLowerCase())
  );
  const jobCounts = useMemo(() => ({
    scheduled: jobs.filter((job) => job.status === "scheduled" || job.status === "pending_confirmation").length,
    active: jobs.filter((job) => job.status === "in_progress").length,
    completed: jobs.filter((job) => job.status === "completed").length,
  }), [jobs]);

  const handleCreateJob = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);

    createJob.mutate({
      data: {
        title: fd.get("title") as string,
        contactName: customerName || fd.get("contactName") as string,
        contactPhone: customerPhone || fd.get("contactPhone") as string,
        ...(selectedContact?.id ? { contactId: selectedContact.id } : {}),
        assignedEngineer: (fd.get("assignedEngineer") as string).trim() || null,
        serviceType: fd.get("serviceType") as string,
        address: siteAddress || fd.get("address") as string,
        scheduledAt: fd.get("scheduledAt") as string || new Date().toISOString(),
        estimatedDuration: Number(fd.get("estimatedDuration")) || 60,
        estimatedValue: Number(fd.get("estimatedValue")) || 0,
        status: "scheduled"
      }
    }, {
      onSuccess: () => {
        closeCreate();
        queryClient.invalidateQueries({ queryKey: ['/api/jobs'] });
        toast({ title: "Job scheduled successfully" });
      }
    });
  };

  const updateStatus = (id: number, status: JobInputStatus) => {
    updateJob.mutate({ id, data: { status } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['/api/jobs'] });
        toast({ title: "Job status updated" });
      }
    });
  };

  return (
    <div className="flex min-h-[100dvh] flex-1 flex-col bg-background">
      <div className="shrink-0 border-b border-border bg-background/95 px-4 py-5 sm:px-6 sm:py-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-primary">Field operations</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Job schedule</h1>
            <p className="mt-1 text-sm text-muted-foreground">A clear run sheet for every visit, customer and engineer.</p>
          </div>

          <Dialog open={isCreateOpen} onOpenChange={(open) => open ? setIsCreateOpen(true) : closeCreate()}>
            <DialogTrigger asChild>
              <Button className="min-h-11 w-full gap-2 px-4 sm:w-auto"><Plus size={16} /> New job</Button>
            </DialogTrigger>
            <DialogContent className="max-w-xl">
              <DialogHeader>
                <DialogTitle>Schedule New Job</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreateJob} className="space-y-4 pt-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="job-contact-link">Customer record (optional)</Label>
                    <select id="job-contact-link" className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={selectedContactId ?? ""}
                      onChange={(event) => {
                        const nextId = event.target.value ? Number(event.target.value) : null;
                        setSelectedContactId(nextId);
                        const next = contacts.find((contact) => contact.id === nextId);
                        setCustomerName(next?.name ?? "");
                        setCustomerPhone(next?.phone ?? "");
                        setSiteAddress(next?.address ?? "");
                      }}
                      data-testid="select-job-contact">
                      <option value="">No linked customer</option>
                      {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}{contact.email ? ` · ${contact.email}` : ""}</option>)}
                    </select>
                    {selectedContact && <p className="text-xs text-muted-foreground">Linked to {selectedContact.name}. Edit the site address below if this job is at a different location.</p>}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="title">Job Title</Label>
                    <Input id="title" name="title" required placeholder="e.g. Roof Inspection" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="serviceType">Service Type</Label>
                    <Select name="serviceType" defaultValue="Inspection">
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Inspection">Inspection</SelectItem>
                        <SelectItem value="Repair">Repair</SelectItem>
                        <SelectItem value="Installation">Installation</SelectItem>
                        <SelectItem value="Emergency">Emergency</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="contactName">Customer Name</Label>
                    <Input id="contactName" name="contactName" value={customerName} onChange={(event) => setCustomerName(event.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="contactPhone">Phone</Label>
                    <Input id="contactPhone" name="contactPhone" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} required />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="assignedEngineer">Assigned engineer</Label>
                    <Input id="assignedEngineer" name="assignedEngineer" placeholder="Engineer name" />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="address">Address</Label>
                    <Input id="address" name="address" value={siteAddress} onChange={(event) => setSiteAddress(event.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="scheduledAt">Date & Time</Label>
                    <Input id="scheduledAt" name="scheduledAt" type="datetime-local" required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="estimatedDuration">Est. Duration (minutes)</Label>
                    <Input id="estimatedDuration" name="estimatedDuration" type="number" defaultValue="60" />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="estimatedValue">Estimated Value (£)</Label>
                    <Input id="estimatedValue" name="estimatedValue" type="number" defaultValue="0" />
                  </div>
                </div>
                <DialogFooter className="pt-4">
                  <Button type="button" variant="outline" onClick={closeCreate}>Cancel</Button>
                  <Button type="submit" disabled={createJob.isPending}>
                    {createJob.isPending ? "Saving..." : "Schedule Job"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-muted/10 px-4 py-4 pb-24 sm:px-6 sm:py-6">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="border border-border bg-card px-3 py-3 sm:px-4">
              <p className="text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground">Booked / awaiting</p>
              <p className="mt-1 font-mono text-xl font-semibold text-foreground">{isLoading ? "—" : jobCounts.scheduled}</p>
            </div>
            <div className="border border-border bg-card px-3 py-3 sm:px-4">
              <p className="text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground">In progress</p>
              <p className="mt-1 font-mono text-xl font-semibold text-primary">{isLoading ? "—" : jobCounts.active}</p>
            </div>
            <div className="border border-border bg-card px-3 py-3 sm:px-4">
              <p className="text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground">Completed</p>
              <p className="mt-1 font-mono text-xl font-semibold text-foreground">{isLoading ? "—" : jobCounts.completed}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search job, customer, service or address"
                aria-label="Search jobs"
                className="min-h-11 pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">{isLoading ? "Loading work orders…" : `${filteredJobs.length} ${filteredJobs.length === 1 ? "job" : "jobs"} shown`}</p>
          </div>

          {isError ? (
            <div className="flex flex-col items-start gap-4 border border-destructive/25 bg-destructive/5 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="font-semibold">Schedule could not be loaded</p><p className="mt-1 text-sm text-muted-foreground">Your work orders have not been changed. Retry to reconnect.</p></div>
              <Button variant="outline" className="min-h-11 gap-2" onClick={() => void refetch()}><RefreshCw size={15} />Retry</Button>
            </div>
          ) : isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="animate-pulse border border-border bg-card p-4"><div className="h-4 w-1/3 rounded bg-muted" /><div className="mt-4 h-5 w-3/4 rounded bg-muted/80" /><div className="mt-3 h-3 w-2/3 rounded bg-muted/60" /><div className="mt-6 h-10 rounded bg-muted/50" /></div>)}
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="border border-dashed border-border bg-card/70 px-5 py-12 text-center">
              <Wrench className="mx-auto text-primary/70" size={24} />
              <p className="mt-3 font-semibold">{search ? "No jobs match that search" : "No jobs on the schedule yet"}</p>
              <p className="mt-1 text-sm text-muted-foreground">{search ? "Try another customer, service or site address." : "Add the next visit and keep its customer and timing together."}</p>
              {!search && <Button className="mt-4 min-h-11 gap-2" onClick={() => setIsCreateOpen(true)}><Plus size={15} />Schedule a job</Button>}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 lg:gap-6">
              {filteredJobs.map(job => {
                const status = jobStatusConfig[job.status as keyof typeof jobStatusConfig] ?? jobStatusConfig.scheduled;
                return (
                  <Card key={job.id} className="flex flex-col rounded-lg border-border bg-card shadow-none">
                    <CardHeader className="border-b border-border p-4 pb-3">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <Badge variant="outline" className={`${status.color} rounded-md text-[10px]`}>
                          {status.label}
                        </Badge>
                        <span className="text-right font-mono text-xs font-semibold text-primary">
                          {format(new Date(job.scheduledAt), "EEE d MMM")}
                        </span>
                      </div>
                      <CardTitle className="text-lg leading-snug text-foreground">
                         <Link href={`/jobs/${job.id}`} className="hover:text-primary transition-colors" data-testid={`link-job-detail-${job.id}`}>
                           {job.title}
                         </Link>
                       </CardTitle>
                      <CardDescription className="mt-2 flex items-start gap-2 text-xs leading-relaxed">
                        <MapPin size={14} className="mt-0.5 shrink-0 text-primary"/> <span>{job.address || "Site address not recorded"}</span>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex-1 space-y-3 px-4 pb-3 pt-4">
                      <div className="grid grid-cols-2 gap-x-2 gap-y-3 text-sm">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Clock size={16} className="text-primary"/>
                          <span className="font-mono font-medium text-foreground">{format(new Date(job.scheduledAt), "HH:mm")}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <ListFilter size={16} className="text-primary"/>
                          <span className="font-medium text-foreground">{job.serviceType}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Calendar size={16} className="text-primary"/>
                          <span className="font-medium text-foreground">{job.estimatedDuration ? `${job.estimatedDuration} min` : "Not set"}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <DollarSign size={16} className="text-primary"/>
                          <span className="font-medium text-foreground">
                            {job.estimatedValue ? formatCurrency(job.estimatedValue) : "—"}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 border border-border/80 bg-background/30 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Customer</p>
                        <p className="mt-1 text-sm font-semibold text-foreground">{job.contactName}</p>
                        <a href={`tel:${job.contactPhone}`} onClick={(event) => event.stopPropagation()} className="mt-1 inline-flex min-h-8 items-center text-xs text-primary underline-offset-2 hover:underline">{job.contactPhone}</a>
                        {job.assignedEngineer && <p className="mt-1 text-xs text-muted-foreground">Engineer · {job.assignedEngineer}</p>}
                      </div>
                    </CardContent>
                    <CardFooter className="flex gap-2 border-t border-border bg-muted/15 p-3 sm:p-4">
                      <Select
                        value={job.status}
                        onValueChange={(val) => updateStatus(job.id, val as JobInputStatus)}
                      >
                        <SelectTrigger className="min-h-11 min-w-0 flex-1 text-xs sm:text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pending_confirmation">Pending Confirmation</SelectItem>
                          <SelectItem value="scheduled">Scheduled</SelectItem>
                          <SelectItem value="in_progress">In Progress</SelectItem>
                          <SelectItem value="completed">Completed</SelectItem>
                          <SelectItem value="cancelled">Cancelled</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button size="sm" variant="outline" className="min-h-11 px-4" onClick={() => setEditingId(job.id)}>Edit</Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {editingId && (
        <JobEditDialog
          id={editingId}
          open={!!editingId}
          onOpenChange={(open) => !open && setEditingId(null)}
        />
      )}
    </div>
  );
}
