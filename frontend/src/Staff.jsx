import { useEffect, useState } from 'react';
import { api } from './api.js';

const emptyForm = () => ({ name: '', email: '', role: 'Attendant', password: '', active: true });

function currentAccount() {
  try {
    return JSON.parse(localStorage.getItem('pf-user') || 'null') || {};
  } catch {
    return {};
  }
}

export default function Staff() {
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const account = currentAccount();
  const isOwner = account.role === 'Owner';

  const loadMembers = async () => {
    setMembers(await api('/users'));
  };

  useEffect(() => {
    loadMembers().catch((loadError) => setError(loadError.message));
  }, []);

  const startCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError('');
    setMessage('');
    setShowForm(true);
  };

  const startEdit = (member) => {
    setEditingId(member.id);
    setForm({
      name: member.name,
      email: member.email,
      role: member.role,
      password: '',
      active: Boolean(member.active),
    });
    setError('');
    setMessage('');
    setShowForm(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const body = {
      name: form.name,
      email: form.email,
      role: form.role,
      active: form.active,
    };
    if (form.password) body.password = form.password;
    if (!editingId && !body.password) {
      setError('Set an initial password for the new staff account.');
      return;
    }

    try {
      if (editingId) {
        await api(`/users/${editingId}`, { method: 'PATCH', body });
        setMessage('Staff account updated.');
      } else {
        await api('/users', { method: 'POST', body });
        setMessage('Staff account created.');
      }
      await loadMembers();
      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm());
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const deactivate = async (member) => {
    if (!window.confirm(`Deactivate ${member.name}'s account?`)) return;
    setError('');
    setMessage('');
    try {
      await api(`/users/${member.id}`, { method: 'DELETE' });
      await loadMembers();
      setMessage(`${member.name}'s account was deactivated.`);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  };

  const reactivate = async (member) => {
    setError('');
    setMessage('');
    try {
      await api(`/users/${member.id}`, {
        method: 'PATCH',
        body: { active: true },
      });
      await loadMembers();
      setMessage(`${member.name}'s account was reactivated.`);
    } catch (updateError) {
      setError(updateError.message);
    }
  };

  return (
    <>
      <div className="pagetitle">
        <div>
          <small className="eyebrow">PARKING OPERATIONS</small>
          <h1>Staff management</h1>
          <p>Create accounts, update access and deactivate or reactivate staff.</p>
        </div>
        <button className="btn primary" type="button" onClick={startCreate}>+ Add staff member</button>
      </div>

      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}

      {showForm && (
        <form className="panel form" onSubmit={submit}>
          <h3>{editingId ? 'Edit staff account' : 'Create staff account'}</h3>
          <label>
            Full name
            <input
              required
              maxLength={120}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label>
            Email
            <input
              required
              type="email"
              maxLength={254}
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
            />
          </label>
          <label>
            Role
            <select
              value={form.role}
              disabled={editingId === account.id}
              onChange={(event) => setForm({ ...form, role: event.target.value })}
            >
              {(!isOwner && form.role === 'Owner') && <option>Owner</option>}
              {isOwner && <option>Owner</option>}
              <option>Manager</option>
              <option>Attendant</option>
              <option>Cashier</option>
            </select>
          </label>
          <label>
            {editingId ? 'New password (optional)' : 'Initial password'}
            <input
              type="password"
              required={!editingId}
              minLength={10}
              autoComplete="new-password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              placeholder={editingId ? 'Leave blank to keep current password' : 'At least 10 characters'}
            />
          </label>
          {editingId && (
            <label>
              <input
                type="checkbox"
                checked={form.active}
                disabled={editingId === account.id && form.active}
                onChange={(event) => setForm({ ...form, active: event.target.checked })}
              />
              Account active
            </label>
          )}
          <div className="filters">
            <button className="btn primary" type="submit">{editingId ? 'Save changes' : 'Create account'}</button>
            <button className="btn outline" type="button" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="panel tablepanel">
        <h3>Team members</h3>
        {members.map((member) => {
          const canManage = isOwner || (member.facilityId === account.facilityId && member.role !== 'Owner');
          return (
            <div className="exitrow" key={member.id}>
              <b>{member.name}<small>{member.email}</small></b>
              <span>{member.role}</span>
              <span className={`badge ${member.active ? 'green' : 'red'}`}>
                {member.active ? 'Active' : 'Inactive'}
              </span>
              {canManage && (
                <span>
                  <button className="linkbtn" type="button" onClick={() => startEdit(member)}>Edit</button>
                  {member.active
                    ? <button className="linkbtn" type="button" disabled={member.id === account.id} onClick={() => deactivate(member)}>Deactivate</button>
                    : <button className="linkbtn" type="button" onClick={() => reactivate(member)}>Reactivate</button>}
                </span>
              )}
            </div>
          );
        })}
        {!members.length && !error && <p className="empty">No staff accounts found.</p>}
      </section>
    </>
  );
}
