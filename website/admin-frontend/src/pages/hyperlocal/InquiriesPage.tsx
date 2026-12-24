import { useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { CheckCircle, Clock, Eye, Phone, Prohibit, ShieldCheck, WhatsappLogo } from '@phosphor-icons/react';
import { PageHeader } from '@/components/shared/PageHeader';
import { DataTable } from '@/components/shared/DataTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  useActivateInquiry,
  useInquiriesList,
  useInquiryDetail,
  useInquirySummary,
  useRejectInquiry,
  useUpdateInquiryStatus,
  useVerifyInquiryPayment,
} from '@/hooks/useHyperlocal';
import type { InquiryStatus, OfflinePaymentMethod, PlanOfferInquiryRecord } from '@/api/hyperlocal';
import { cn } from '@/lib/utils';

const STATUS_TABS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'payment_pending', label: 'Payment Pending' },
  { key: 'payment_verified', label: 'Payment Verified' },
  { key: 'activated', label: 'Activated' },
  { key: 'rejected', label: 'Rejected' },
];

const STATUS_STYLES: Record<InquiryStatus, { label: string; cls: string }> = {
  new: { label: 'New', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30' },
  contacted: { label: 'Contacted', cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30' },
  payment_pending: { label: 'Payment Pending', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  payment_verified: { label: 'Payment Verified', cls: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30' },
  activated: { label: 'Activated', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  rejected: { label: 'Rejected', cls: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30' },
};

const TYPE_LABEL: Record<string, string> = {
  subscription_plan: 'Subscription Plan',
  offer_posting: 'Offer Posting',
  featured_offer: 'Featured Offer',
};

const InquiryStatusPill = ({ status }: { status: InquiryStatus }) => {
  const meta = STATUS_STYLES[status] || { label: status, cls: 'bg-muted text-muted-foreground border-border' };
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', meta.cls)}>
      {meta.label}
    </span>
  );
};

export const InquiriesPage = () => {
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [nextStatus, setNextStatus] = useState<'new' | 'contacted' | 'payment_pending'>('contacted');
  const [adminNotes, setAdminNotes] = useState('');
  const [payMethod, setPayMethod] = useState<OfflinePaymentMethod>('upi');
  const [payRef, setPayRef] = useState('');
  const [verifiedAmount, setVerifiedAmount] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [activateNote, setActivateNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);

  const { data: summary } = useInquirySummary();
  const { data, isLoading } = useInquiriesList({
    status: statusFilter === 'all' ? undefined : statusFilter,
    inquiryType: typeFilter === 'all' ? undefined : typeFilter,
    search: search.trim() || undefined,
    page,
    limit: 20,
  });
  const { data: detail, isLoading: detailLoading } = useInquiryDetail(selectedId);

  const updateStatus = useUpdateInquiryStatus();
  const verifyPayment = useVerifyInquiryPayment();
  const activateInquiry = useActivateInquiry();
  const rejectInquiry = useRejectInquiry();

  useEffect(() => {
    if (!detail) return;
    setAdminNotes(detail.adminNotes || '');
    setNextStatus(
      detail.status === 'new' || detail.status === 'contacted' || detail.status === 'payment_pending'
        ? detail.status
        : 'payment_pending'
    );
    setVerifiedAmount(String(detail.offlinePayment?.verifiedAmount ?? detail.requestedAmount ?? 0));
    setPayRef(detail.offlinePayment?.reference || '');
    setPayMethod((detail.offlinePayment?.method as OfflinePaymentMethod) || 'upi');
    setOverrideReason('');
    setVerifyNote('');
    setActivateNote('');
    setRejectReason('');
    setShowRejectBox(false);
  }, [detail]);

  const countForTab = (key: string) => {
    if (!summary) return undefined;
    if (key === 'all') return summary.openTotal + summary.activated + summary.rejected;
    return summary[key as keyof typeof summary];
  };

  const columns: ColumnDef<PlanOfferInquiryRecord>[] = [
    {
      id: 'code',
      header: 'Inquiry',
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-foreground">{row.original.inquiryCode}</p>
          <p className="text-xs text-muted-foreground">{TYPE_LABEL[row.original.inquiryType] || row.original.inquiryType}</p>
        </div>
      ),
    },
    {
      id: 'business',
      header: 'Business & Contact',
      cell: ({ row }) => (
        <div>
          <p className="font-medium">{row.original.business?.name || '—'}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.contactSnapshot?.name} · {row.original.contactSnapshot?.phone}
          </p>
        </div>
      ),
    },
    {
      id: 'target',
      header: 'Plan / Offer',
      cell: ({ row }) => {
        const planName = row.original.planSnapshot?.name || row.original.plan?.name;
        const offerTitle = row.original.offerSnapshot?.title || row.original.offer?.title;
        return (
          <div>
            <p className="text-sm font-medium">{planName || offerTitle || '—'}</p>
            <p className="text-xs text-muted-foreground">₹{Number(row.original.requestedAmount || 0).toLocaleString('en-IN')}</p>
          </div>
        );
      },
    },
    {
      id: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <div className="space-y-1">
          <InquiryStatusPill status={row.original.status} />
          {row.original.offlinePayment?.reference ? (
            <p className="max-w-[180px] truncate text-[11px] text-muted-foreground">
              Ref: {row.original.offlinePayment.reference}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: 'createdAt',
      header: 'Submitted',
      cell: ({ row }) => <span className="text-xs text-muted-foreground">{new Date(row.original.createdAt).toLocaleString()}</span>,
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setSelectedId(row.original._id)}>
            <Eye className="h-3.5 w-3.5" /> Manage
          </Button>
        </div>
      ),
    },
  ];

  const isVerifiable = Boolean(detail && ['new', 'contacted', 'payment_pending'].includes(detail.status));
  const isFreeOfferApproval = Boolean(
    detail && detail.inquiryType === 'offer_posting' && !detail.plan && Number(detail.requestedAmount) === 0 && detail.offer
  );
  const canActivate = Boolean(
    detail && (detail.status === 'payment_verified' || (isFreeOfferApproval && ['new', 'contacted', 'payment_pending'].includes(detail.status)))
  );
  const canReject = Boolean(detail && detail.status !== 'activated' && detail.status !== 'rejected');
  const amountDiffers = Boolean(detail && Number(verifiedAmount) !== Number(detail.requestedAmount));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Plan & Offer Inquiries"
        description="Manage offline payment inquiries for paid subscription plans and local offers. Verify payment manually before activating."
      />

      {summary ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'New', val: summary.new, tone: 'text-sky-600' },
            { label: 'Contacted', val: summary.contacted, tone: 'text-indigo-600' },
            { label: 'Payment Pending', val: summary.payment_pending, tone: 'text-amber-600' },
            { label: 'Payment Verified', val: summary.payment_verified, tone: 'text-teal-600' },
            { label: 'Activated', val: summary.activated, tone: 'text-emerald-600' },
            { label: 'Rejected', val: summary.rejected, tone: 'text-red-600' },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">{card.label}</p>
              <p className={cn('mt-1 text-2xl font-bold', card.tone)}>{card.val}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((t) => {
          const count = countForTab(t.key);
          return (
            <Button
              key={t.key}
              size="sm"
              variant={statusFilter === t.key ? 'default' : 'outline'}
              onClick={() => { setStatusFilter(t.key); setPage(1); }}
            >
              {t.label}
              {count !== undefined ? <span className="ml-1.5 opacity-75">({count})</span> : null}
            </Button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3">
        <Input
          className="max-w-xs"
          placeholder="Search code, owner, phone, reference…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
          <SelectTrigger className="w-48"><SelectValue placeholder="All inquiry types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="subscription_plan">Subscription Plan</SelectItem>
            <SelectItem value="offer_posting">Offer Posting</SelectItem>
            <SelectItem value="featured_offer">Featured Offer</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <DataTable
        columns={columns}
        data={data?.data ?? []}
        isLoading={isLoading}
        page={page}
        pageCount={data?.pagination.pages ?? 1}
        onPageChange={setPage}
        emptyMessage="No inquiries found for the selected filters."
      />

      <Dialog open={Boolean(selectedId)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span>{detail?.inquiryCode || 'Inquiry Details'}</span>
              {detail ? <InquiryStatusPill status={detail.status} /> : null}
            </DialogTitle>
            <DialogDescription>
              Offline verification & activation workflow. Every action is recorded in the audit log.
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !detail ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading inquiry…</div>
          ) : (
            <div className="space-y-5 text-sm">
              <div className="grid gap-3 rounded-xl border bg-muted/30 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Business</p>
                  <p className="mt-1 font-semibold">{detail.business?.name || '—'}</p>
                  <p className="text-xs text-muted-foreground">{detail.business?.category || ''} · {detail.business?.verificationStatus || ''}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Contact</p>
                  <p className="mt-1 font-semibold">{detail.contactSnapshot.name}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Phone className="h-3.5 w-3.5" /> {detail.contactSnapshot.phone}
                    {detail.contactSnapshot.whatsapp ? (
                      <>
                        <WhatsappLogo className="ml-2 h-3.5 w-3.5 text-emerald-600" /> {detail.contactSnapshot.whatsapp}
                      </>
                    ) : null}
                  </p>
                  {detail.contactSnapshot.email ? <p className="text-xs text-muted-foreground">{detail.contactSnapshot.email}</p> : null}
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Requested Plan / Offer</p>
                  <p className="mt-1 font-semibold">
                    {detail.planSnapshot?.name || detail.plan?.name || detail.offerSnapshot?.title || detail.offer?.title || '—'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {TYPE_LABEL[detail.inquiryType] || detail.inquiryType}
                    {detail.planSnapshot?.durationDays ? ` · ${detail.planSnapshot.durationDays} days` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Requested Amount</p>
                  <p className="mt-1 text-lg font-bold text-foreground">₹{Number(detail.requestedAmount || 0).toLocaleString('en-IN')}</p>
                </div>
                {detail.contactSnapshot.note ? (
                  <div className="sm:col-span-2">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Owner Note</p>
                    <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{detail.contactSnapshot.note}</p>
                  </div>
                ) : null}
              </div>

              {detail.status === 'activated' && detail.activation ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                  <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle className="h-4 w-4" /> Activated
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Activated at {detail.activation.activatedAt ? new Date(detail.activation.activatedAt).toLocaleString() : '—'}
                    {detail.activation.activatedBy?.name ? ` by ${detail.activation.activatedBy.name}` : ''}
                    {detail.activation.endsAt ? ` · Valid until ${new Date(detail.activation.endsAt).toLocaleDateString()}` : ''}
                  </p>
                </div>
              ) : null}

              {detail.status === 'rejected' && detail.rejectionReason ? (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4">
                  <p className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
                    <Prohibit className="h-4 w-4" /> Rejected
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{detail.rejectionReason}</p>
                </div>
              ) : null}

              {detail.offlinePayment?.verifiedAt ? (
                <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-4">
                  <p className="flex items-center gap-2 font-semibold text-teal-700 dark:text-teal-300">
                    <ShieldCheck className="h-4 w-4" /> Offline Payment Verified
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Method: <strong className="uppercase">{detail.offlinePayment.method}</strong> · Ref: <strong>{detail.offlinePayment.reference}</strong> · Amount: <strong>₹{detail.offlinePayment.verifiedAmount}</strong>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Verified {new Date(detail.offlinePayment.verifiedAt).toLocaleString()}
                    {detail.offlinePayment.verifiedBy?.name ? ` by ${detail.offlinePayment.verifiedBy.name}` : ''}
                  </p>
                </div>
              ) : null}

              {detail.status !== 'activated' && detail.status !== 'rejected' ? (
                <div className="space-y-3 rounded-xl border p-4">
                  <p className="font-semibold">Follow-up Status & Admin Notes</p>
                  {isVerifiable ? (
                    <Select value={nextStatus} onValueChange={(v) => setNextStatus(v as 'new' | 'contacted' | 'payment_pending')}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="new">New</SelectItem>
                        <SelectItem value="contacted">Contacted</SelectItem>
                        <SelectItem value="payment_pending">Payment Pending</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : null}
                  <textarea
                    rows={2}
                    className="flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                    placeholder="Internal admin notes (not shown to business owner)…"
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={updateStatus.isPending}
                    onClick={() =>
                      updateStatus.mutate(
                        {
                          id: detail._id,
                          payload: {
                            ...(isVerifiable && nextStatus !== detail.status ? { status: nextStatus } : {}),
                            adminNotes,
                          },
                        },
                        {
                          onSuccess: () => toast.success('Inquiry updated.'),
                          onError: (e: any) => toast.error(e.response?.data?.error?.message || 'Update failed.'),
                        }
                      )
                    }
                  >
                    {updateStatus.isPending ? 'Saving…' : 'Save Notes / Status'}
                  </Button>
                </div>
              ) : null}

              {isVerifiable ? (
                <div className="space-y-3 rounded-xl border border-teal-500/30 p-4">
                  <p className="font-semibold">Verify Offline Payment</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Select value={payMethod} onValueChange={(v) => setPayMethod(v as OfflinePaymentMethod)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="upi">UPI</SelectItem>
                        <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="cheque">Cheque</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="UTR / Receipt / Reference *"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                    />
                    <Input
                      type="number"
                      min="0"
                      placeholder="Verified ₹"
                      value={verifiedAmount}
                      onChange={(e) => setVerifiedAmount(e.target.value)}
                    />
                  </div>
                  {amountDiffers ? (
                    <Input
                      placeholder="Super-admin override reason (required when amount differs)"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  ) : null}
                  <Input
                    placeholder="Verification note (optional)"
                    value={verifyNote}
                    onChange={(e) => setVerifyNote(e.target.value)}
                  />
                  <Button
                    disabled={payRef.trim().length < 3 || verifyPayment.isPending}
                    onClick={() =>
                      verifyPayment.mutate(
                        {
                          id: detail._id,
                          payload: {
                            method: payMethod,
                            reference: payRef.trim(),
                            verifiedAmount: Number(verifiedAmount),
                            note: verifyNote.trim() || undefined,
                            amountOverrideReason: amountDiffers ? overrideReason.trim() : undefined,
                          },
                        },
                        {
                          onSuccess: () => toast.success('Offline payment verified. Ready to activate.'),
                          onError: (e: any) => toast.error(e.response?.data?.error?.message || 'Verification failed.'),
                        }
                      )
                    }
                  >
                    <ShieldCheck className="h-4 w-4" /> {verifyPayment.isPending ? 'Verifying…' : 'Mark Payment Verified'}
                  </Button>
                </div>
              ) : null}

              {canActivate ? (
                <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                    {detail.plan ? 'Activate Subscription Plan' : 'Approve Offer'}
                  </p>
                  <Input
                    placeholder="Activation note (optional)"
                    value={activateNote}
                    onChange={(e) => setActivateNote(e.target.value)}
                  />
                  <Button
                    disabled={activateInquiry.isPending}
                    onClick={() => {
                      if (!window.confirm('Activate this plan / approve this offer now? This cannot be duplicated.')) return;
                      activateInquiry.mutate(
                        { id: detail._id, payload: { note: activateNote.trim() || undefined } },
                        {
                          onSuccess: () => toast.success('Inquiry activated and owner notified.'),
                          onError: (e: any) => toast.error(e.response?.data?.error?.message || 'Activation failed.'),
                        }
                      );
                    }}
                  >
                    <CheckCircle className="h-4 w-4" /> {activateInquiry.isPending ? 'Activating…' : 'Activate Now'}
                  </Button>
                </div>
              ) : null}

              {canReject ? (
                <div className="space-y-2 rounded-xl border border-red-500/20 p-4">
                  {!showRejectBox ? (
                    <Button size="sm" variant="outline" className="text-destructive" onClick={() => setShowRejectBox(true)}>
                      <Prohibit className="h-4 w-4" /> Reject Inquiry
                    </Button>
                  ) : (
                    <>
                      <Input
                        placeholder="Rejection reason (shown to owner, min 3 chars)…"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={rejectReason.trim().length < 3 || rejectInquiry.isPending}
                          onClick={() =>
                            rejectInquiry.mutate(
                              { id: detail._id, reason: rejectReason.trim() },
                              {
                                onSuccess: () => toast.success('Inquiry rejected.'),
                                onError: (e: any) => toast.error(e.response?.data?.error?.message || 'Reject failed.'),
                              }
                            )
                          }
                        >
                          {rejectInquiry.isPending ? 'Rejecting…' : 'Confirm Reject'}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setShowRejectBox(false)}>Cancel</Button>
                      </div>
                    </>
                  )}
                </div>
              ) : null}

              {detail.auditLog && detail.auditLog.length > 0 ? (
                <div className="space-y-2 rounded-xl border p-4">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Clock className="h-4 w-4" /> Audit Timeline
                  </p>
                  <div className="space-y-2">
                    {[...detail.auditLog].reverse().map((entry, idx) => (
                      <div key={`${entry.at}-${idx}`} className="border-l-2 border-teal-500/40 pl-3 text-xs">
                        <p className="font-semibold text-foreground">
                          {entry.action.replace(/_/g, ' ')} {entry.toStatus ? `→ ${entry.toStatus.replace(/_/g, ' ')}` : ''}
                        </p>
                        <p className="text-muted-foreground">
                          {new Date(entry.at).toLocaleString()} · {entry.actorRole || 'system'}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedId(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
