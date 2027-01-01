import { emailProblem, failureText, importantOnlyProblem, subscribeRequest } from './subscribe';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing`);
  return found;
}

function notice(tone: 'success' | 'danger', heading: string, body: string): HTMLElement {
  const box = document.createElement('div');
  box.className = `notice notice-${tone}`;
  const strong = document.createElement('strong');
  strong.textContent = heading;
  const text = document.createElement('p');
  text.textContent = body;
  box.append(strong, text);
  return box;
}

function setUp(): void {
  const form = element('subscribe-form', HTMLFormElement);
  const email = element('email', HTMLInputElement);
  const emailError = element('email-error', HTMLElement);
  const typesImportant = element('types-important', HTMLElement);
  const typesError = element('types-error', HTMLElement);
  const submit = element('subscribe-submit', HTMLButtonElement);
  const result = element('subscribe-result', HTMLElement);

  const showEmailProblem = (problem: string | null): void => {
    emailError.textContent = problem ?? '';
    email.setAttribute('aria-invalid', String(problem !== null));
  };

  const typesProblem = (): string | null => {
    const request = subscribeRequest(new FormData(form));
    return importantOnlyProblem(request.frequency, request.launch_types);
  };

  const refreshTypes = (): void => {
    const request = subscribeRequest(new FormData(form));
    typesImportant.hidden = request.frequency !== 'important_only';
    typesError.textContent = typesProblem() ?? '';
  };

  form.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.name !== 'email') refreshTypes();
  });

  email.addEventListener('blur', () => {
    if (email.value.trim() !== '') showEmailProblem(emailProblem(email.value));
  });
  email.addEventListener('input', () => {
    if (email.getAttribute('aria-invalid') === 'true') showEmailProblem(emailProblem(email.value));
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    result.replaceChildren();

    const problem = emailProblem(email.value);
    showEmailProblem(problem);
    if (problem !== null) {
      email.focus();
      return;
    }
    const types = typesProblem();
    typesError.textContent = types ?? '';
    if (types !== null) {
      form.querySelector<HTMLInputElement>('input[name="launch_types"]')?.focus();
      return;
    }

    void send();
  });

  const send = async (): Promise<void> => {
    const request = subscribeRequest(new FormData(form));
    submit.disabled = true;
    submit.textContent = 'Subscribing';
    form.setAttribute('aria-busy', 'true');
    try {
      let response: Response;
      try {
        response = await fetch('/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(request),
        });
      } catch {
        result.replaceChildren(notice('danger', 'Not saved', failureText(null, null)));
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        result.replaceChildren(notice('danger', 'Not saved', failureText(response.status, body)));
        return;
      }
      result.replaceChildren(
        notice(
          'success',
          'Choices saved',
          `Emails will go to ${request.email}, with no confirmation email first. If this address is new, its first digest goes out at the first 00:30 UTC run that finds a launch you follow. If it was already subscribed, these choices replace the old ones.`,
        ),
      );
    } finally {
      submit.disabled = false;
      submit.textContent = 'Subscribe';
      form.removeAttribute('aria-busy');
    }
  };

  refreshTypes();
}

setUp();
