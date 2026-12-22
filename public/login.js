const $ = (id) => document.getElementById(id);
let signup = false;

$('toggle').onclick = () => {
  signup = !signup;
  $('intro').textContent = signup ? 'Create an account (password: 8+ characters).' : 'Log in to see your lists.';
  $('submit').textContent = signup ? 'Sign up' : 'Log in';
  $('toggle').textContent = signup ? 'Have an account? Log in' : 'New here? Create an account';
  $('password').autocomplete = signup ? 'new-password' : 'current-password';
  $('error').textContent = '';
};

$('auth').onsubmit = async (e) => {
  e.preventDefault();
  $('error').textContent = '';
  $('submit').disabled = true;
  try {
    const res = await fetch(signup ? '/api/signup' : '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'todo' },
      body: JSON.stringify({ email: $('email').value, password: $('password').value }),
    });
    if (res.ok) return location.assign('/');
    $('error').textContent = (await res.json()).error;
  } catch {
    $('error').textContent = 'Could not reach the server. Check your connection.';
  }
  $('submit').disabled = false;
};
