const demoContacts = [
  { name: 'Sara Alami', email: 'sara@example.test', source: 'LinkedIn' },
  { name: 'Nadia Tazi', email: 'nadia@example.test', source: 'Site web' },
]

export default function ContactsPage() {
  return (
    <main>
      <h1>Contacts</h1>
      <p>Données de démonstration</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Nom</th>
            <th scope="col">E-mail</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {demoContacts.map((contact) => (
            <tr key={contact.email}>
              <td>{contact.name}</td>
              <td>{contact.email}</td>
              <td>{contact.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}
