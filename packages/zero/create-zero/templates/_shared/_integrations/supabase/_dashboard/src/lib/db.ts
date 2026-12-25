import type { Invoice, User } from './models'
import { supabaseFor } from './supabase.server'

/**
 * Supabase-backed data layer. SERVER-ONLY. Mirrors the in-memory stub's exported
 * surface (listUsers / listInvoices / invoiceById), so the dashboard's loaders
 * don't change when swapping backends. Every query runs as the visitor who sent
 * `request`.
 *
 * Schema expected in your Supabase Postgres:
 *
 *   create table public.users (
 *     id uuid primary key references auth.users (id) on delete cascade,
 *     email text not null,
 *     name text not null,
 *     role text not null check (role in ('admin','member')),
 *     created_at timestamptz not null default now()
 *   );
 *
 *   create table public.invoices (
 *     id text primary key,
 *     owner_id uuid not null default auth.uid()
 *       references auth.users (id) on delete cascade,
 *     number text not null,
 *     customer jsonb not null,
 *     items jsonb not null,
 *     status text not null check (status in ('draft','pending','paid')),
 *     issued_at timestamptz not null default now()
 *   );
 *
 * These tables need row-level security: queries use the public anon key, and the
 * policies decide which rows a visitor may read and write. A starting point,
 * where each visitor has their own rows:
 *
 *   alter table public.users enable row level security;
 *   alter table public.invoices enable row level security;
 *   grant select on public.users to authenticated;
 *   grant select, insert, update, delete on public.invoices to authenticated;
 *
 *   create policy "read own profile" on public.users
 *     for select to authenticated using ((select auth.uid()) = id);
 *   create policy "own invoices" on public.invoices
 *     for all to authenticated
 *     using ((select auth.uid()) = owner_id)
 *     with check ((select auth.uid()) = owner_id);
 *
 * Signing up does not add a row to `public.users`: add it with a trigger on
 * `auth.users`, or from server code that uses the service role key (that role
 * then needs a grant of its own). Visitors cannot update the table, because a
 * policy that lets them would also let them change their own `role`.
 */

export async function listUsers(request: Request | undefined): Promise<User[]> {
  const { data, error } = await supabaseFor(request).from('users').select('*')
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  }))
}

export async function listInvoices(request: Request | undefined): Promise<Invoice[]> {
  const { data, error } = await supabaseFor(request).from('invoices').select('*')
  if (error) throw error
  return data.map(rowToInvoice)
}

export async function invoiceById(
  request: Request | undefined,
  id: string,
): Promise<Invoice | undefined> {
  const { data, error } = await supabaseFor(request)
    .from('invoices')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? rowToInvoice(data) : undefined
}

function rowToInvoice(row: any): Invoice {
  return {
    id: row.id,
    number: row.number,
    customer: row.customer,
    items: row.items,
    status: row.status,
    issuedAt: row.issued_at,
  }
}
