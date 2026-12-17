export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load | Healing Broken Trust Portal</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500&family=Public+Sans:wght@400;600&display=swap" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font: 15px/1.5 'Public Sans', system-ui, sans-serif; background: #f7f4ee; color: #232742; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; }
      h1 { font-family: 'Newsreader', Georgia, serif; font-weight: 500; font-size: 1.9rem; margin: 0 0 0.5rem; }
      p { color: #55596b; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.375rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #232742; color: #fff; }
      .secondary { background: #fff; color: #232742; border-color: #ece5d8; }
    </style>
  </head>
  <body>
    <div class="card">
      <img src="https://images.squarespace-cdn.com/content/v1/60691accd867c646bbb350d5/07fa6d7d-a5d2-45b0-8289-9d4deaecf7bf/HBT+-+option+3.png?format=1500w" alt="Healing Broken Trust" style="height:56px;margin-bottom:1.5rem" />
      <h1>This page didn't load</h1>
      <p>Something went wrong on our end. You can try refreshing or head back home.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
  </body>
</html>`;
}
