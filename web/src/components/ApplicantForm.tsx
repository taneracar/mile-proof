import { useEffect, useRef, useState } from 'react';
import { MARKETS } from '@mile-proof/core/onboarding';
import { ApiError, type ApiClient } from '../api/client.ts';
import { Button } from './ui.tsx';

const FIELDS = [
  { name: 'fullName', label: 'Full name', type: 'text', autoComplete: 'name' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel', autoComplete: 'tel' },
  { name: 'vehicleMake', label: 'Make', type: 'text' },
  { name: 'vehicleModel', label: 'Model', type: 'text' },
  { name: 'vehicleYear', label: 'Year', type: 'number' },
] as const;

/** For applications taken by phone. Same validation as the driver app, enforced on the server. */
export function ApplicantForm({ client, onClose, onCreated }: { client: ApiClient; onClose: () => void; onCreated: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => ref.current?.showModal(), []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      await client.signup({
        fullName: String(f.get('fullName')),
        email: String(f.get('email')),
        phone: String(f.get('phone')),
        market: String(f.get('market')) as (typeof MARKETS)[number],
        vehicleMake: String(f.get('vehicleMake')),
        vehicleModel: String(f.get('vehicleModel')),
        vehicleYear: Number(f.get('vehicleYear')),
      });
      onCreated();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {});
        setMessage(err.message);
      } else setMessage(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-full max-w-lg rounded-2xl bg-paper p-0 backdrop:bg-black/30" aria-labelledby="applicant-title">
      <form onSubmit={submit} noValidate className="space-y-4 p-6">
        <h2 id="applicant-title" className="text-lg font-semibold">
          Add an applicant
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map((fd) => (
            <label key={fd.name} className={`block text-sm font-medium ${fd.name === 'fullName' || fd.name === 'email' ? 'col-span-2' : ''}`}>
              {fd.label}
              <input
                name={fd.name}
                type={fd.type}
                autoComplete={'autoComplete' in fd ? fd.autoComplete : 'off'}
                aria-invalid={Boolean(errors[fd.name])}
                aria-describedby={errors[fd.name] ? `${fd.name}-err` : undefined}
                className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 aria-invalid:border-bad"
              />
              {errors[fd.name] && (
                <span id={`${fd.name}-err`} className="mt-1 block text-xs font-normal text-bad">
                  {errors[fd.name]!.join(', ')}
                </span>
              )}
            </label>
          ))}
          <label className="col-span-2 block text-sm font-medium">
            Market
            <select name="market" className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2">
              {MARKETS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>
        {message && (
          <p role="alert" className="text-sm text-bad">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Add applicant'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
