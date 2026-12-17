import type { CustomerInput } from '../services/customers';

export function CustomerContactOptions({
  profile,
  department,
  selected,
}: {
  profile: CustomerInput['profile'];
  department?: string;
  selected?: string;
}) {
  const contacts = profile.contacts.filter(
    (person) => !department || !person.department || person.department === department,
  );
  const main = contacts.find((person) => person.id === profile.mainContactId);
  return (
    <>
      <option value={main?.id === selected ? (main?.id ?? '') : ''}>
        {main ? 'Principal · ' + main.name : 'Sem contato'}
      </option>
      {contacts
        .filter((person) => person.id !== main?.id)
        .map((person) => (
          <option key={person.id} value={person.id}>
            {[person.name, person.role].filter(Boolean).join(' · ')}
          </option>
        ))}
    </>
  );
}
