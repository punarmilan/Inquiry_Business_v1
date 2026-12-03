import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, ShieldAlert, Smartphone, Trash2 } from 'lucide-react';
import PageShell from '../components/PageShell';

const SUPPORT_EMAIL = 'support@inquiryexperts.app';

const dataRows = [
  {
    type: 'Profile info (name, phone, email, address)',
    status: 'deleted',
    statusLabel: 'Deleted / Released',
    detail: 'Personal details are erased immediately and phone/email identifiers are released.',
  },
  {
    type: 'Profile photo, KYC & wallet details',
    status: 'deleted',
    statusLabel: 'Deleted',
    detail: 'All uploaded identity, photo, UPI, and bank payout details are removed.',
  },
  {
    type: 'Saved offers, saved locations & notifications',
    status: 'deleted',
    statusLabel: 'Deleted',
    detail: 'Cleared immediately and active device sessions are signed out.',
  },
  {
    type: 'Business profiles, offers & provider listings',
    status: 'deleted',
    statusLabel: 'Deactivated',
    detail: 'Hidden from public discovery immediately upon deletion.',
  },
  {
    type: 'Booking & payment audit references',
    status: 'retained',
    statusLabel: 'Anonymized',
    detail: 'Retained without personal contact info only where needed for legal/tax compliance.',
  },
] as const;

function DeleteAccountPage() {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName || !trimmedPhone) return;

    const subject = encodeURIComponent('Account Deletion Request – InquiryExperts');
    const body = encodeURIComponent(
      [
        `Full Name: ${trimmedName}`,
        `Registered Phone: ${trimmedPhone}`,
        `Registered Email: ${email.trim() || 'N/A'}`,
        `Reason: ${reason || 'N/A'}`,
        `Additional Notes: ${notes.trim() || 'N/A'}`,
        '',
        'I request permanent deletion of my InquiryExperts account and associated personal data.',
      ].join('\n')
    );

    setSubmitted(true);
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
  };

  return (
    <PageShell
      eyebrow="Account & Privacy"
      title={
        <>
          Delete your <span>InquiryExperts account</span>
        </>
      }
      body="Remove your InquiryExperts account and personal data permanently — either directly inside the Android app or via a web support request if you no longer have the app installed."
    >
      <section className="section pageSection deleteAccountSection" aria-label="Account deletion instructions">
        <div className="deleteGrid">
          <article className="deleteCard">
            <div className="deleteCardHead">
              <span className="deleteCardIcon">
                <Smartphone size={20} aria-hidden="true" />
              </span>
              <div>
                <p className="eyebrow">Instant option</p>
                <h2>Delete directly inside the app</h2>
              </div>
            </div>
            <p className="deleteLead">
              If you have the <strong>InquiryExperts</strong> app installed, you can delete your account immediately:
            </p>
            <ol className="deleteSteps">
              <li>Open the <strong>InquiryExperts</strong> app and sign in to your account.</li>
              <li>Tap the <strong>Profile</strong> tab, then select <strong>Delete Account</strong> (or open <strong>Account settings → Delete Account</strong>).</li>
              <li>Review what will be removed, check the confirmation box, and tap <strong>Delete My Account</strong>.</li>
            </ol>
            <div className="deleteNotice">
              <ShieldAlert size={18} aria-hidden="true" />
              <p>
                In-app account deletion takes effect immediately, signs you out across sessions, and cannot be undone.
              </p>
            </div>
          </article>

          <article className="deleteCard">
            <div className="deleteCardHead">
              <span className="deleteCardIcon">
                <Mail size={20} aria-hidden="true" />
              </span>
              <div>
                <p className="eyebrow">Web request</p>
                <h2>Request deletion without the app</h2>
              </div>
            </div>
            <p className="deleteLead">
              If you have uninstalled the app, submit this form or email{' '}
              <a className="deleteLink" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </a>{' '}
              from your registered details. Requests are processed within <strong>30 days</strong>.
            </p>

            {submitted ? (
              <div className="deleteSuccess" role="status">
                <CheckCircle2 size={22} aria-hidden="true" />
                <div>
                  <strong>Deletion request prepared</strong>
                  <p>
                    Your email client should open with a pre-filled request to{' '}
                    <a className="deleteLink" href={`mailto:${SUPPORT_EMAIL}`}>
                      {SUPPORT_EMAIL}
                    </a>
                    . If it did not open automatically, please email us directly with your registered phone number.
                  </p>
                </div>
              </div>
            ) : (
              <form className="deleteForm" onSubmit={handleSubmit}>
                <div className="deleteField">
                  <label htmlFor="deleteFullName">Full Name *</label>
                  <input
                    id="deleteFullName"
                    type="text"
                    required
                    placeholder="Enter your full name"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                  />
                </div>

                <div className="deleteField">
                  <label htmlFor="deletePhone">Registered Phone Number *</label>
                  <input
                    id="deletePhone"
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </div>

                <div className="deleteField">
                  <label htmlFor="deleteEmail">Registered Email Address (Optional)</label>
                  <input
                    id="deleteEmail"
                    type="email"
                    placeholder="Email linked to your profile"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>

                <div className="deleteField">
                  <label htmlFor="deleteReason">Reason (Optional)</label>
                  <select
                    id="deleteReason"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  >
                    <option value="">— Select a reason —</option>
                    <option value="I no longer use the app">I no longer use the app</option>
                    <option value="Privacy concerns">Privacy concerns</option>
                    <option value="Switching to another service">Switching to another service</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div className="deleteField">
                  <label htmlFor="deleteNotes">Additional Notes (Optional)</label>
                  <textarea
                    id="deleteNotes"
                    rows={3}
                    placeholder="Any additional information..."
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </div>

                <button type="submit" className="primaryAction deleteSubmit">
                  <Trash2 size={17} aria-hidden="true" />
                  Submit Deletion Request
                </button>
              </form>
            )}
          </article>
        </div>

        <article className="deleteCard deleteTableCard">
          <div className="deleteTableHead">
            <p className="eyebrow">Data handling</p>
            <h2>What happens to your data</h2>
          </div>
          <div className="deleteTableWrap">
            <table className="deleteTable">
              <thead>
                <tr>
                  <th>Data Type</th>
                  <th>Action</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {dataRows.map((row) => (
                  <tr key={row.type}>
                    <td>{row.type}</td>
                    <td>
                      <span className={`deleteBadge ${row.status}`}>{row.statusLabel}</span>
                    </td>
                    <td>{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </section>
    </PageShell>
  );
}

export default DeleteAccountPage;
