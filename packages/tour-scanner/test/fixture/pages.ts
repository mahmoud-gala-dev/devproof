/** The five-route fixture the browser test scans. Plain HTML, one string each. */
const shell = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body>
<header><nav><a href="/">Home</a> <a href="/pricing">Pricing</a> <a href="/docs">Docs</a> <a href="/dashboard">Dashboard</a> <a href="/login">Sign in</a> <a href="/logout">Sign out</a> <a href="mailto:sales@fixture.example">Email us</a></nav></header>
<main>${body}</main>
</body></html>`;

export const PAGES: Record<string, string> = {
  '/': shell(
    'Home',
    `<h1>Fixture app</h1><h2>Signed in as sara@client.example</h2>
     <button type="button" data-testid="open-menu" aria-label="Open menu">Open menu</button>
     <button type="button" id="danger">Delete project</button>
     <a href="https://other.example/away">Elsewhere</a>
     <a href="/report.pdf">Report</a>`,
  ),
  '/pricing': shell(
    'Pricing',
    `<h1>Pricing</h1><table><tr><th>Plan</th><th>Price</th></tr><tr><td>Team</td><td>49</td></tr></table>
     <button type="button" aria-label="Show plans">Show plans</button>`,
  ),
  '/docs': shell('Docs', `<h1>Docs</h1><h2>Getting started</h2><div class="card">A card</div><div class="card">Another card</div>`),
  '/dashboard': shell(
    'Dashboard',
    `<h1>Dashboard</h1><div role="dialog" aria-label="Invite teammate"><input name="email" aria-label="Email"><button type="button">Send invite</button></div>
     <div class="card">Stats</div>`,
  ),
  '/login': shell(
    'Sign in',
    `<h1>Sign in</h1><form><label for="email">Email</label><input id="email" name="email" type="email" value="sara@client.example">
     <label for="password">Password</label><input id="password" name="password" type="password" value="hunter2-secret">
     <button type="submit">Sign in</button></form>`,
  ),
};
