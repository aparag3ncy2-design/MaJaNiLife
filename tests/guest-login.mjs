// Only for the disposable localhost test database. Keys identify fixtures, never credentials.
const accounts = {
  204: { mobile: '+919000000204', password: 'marigold' },
  307: { mobile: '+919000000307', password: 'sunset!' },
  509: { mobile: '+919000000509', password: 'tea break' },
  shared: { mobile: '+919000003307', password: 'lotus' },
}

export function loginData(key) {
  if (typeof key !== 'object' && !Object.hasOwn(accounts, key))
    return { action: 'login', unified: true, code: key }
  const { mobile, password } = typeof key === 'object' ? key : accounts[key]
  return { action: 'login', mobile, password }
}

export async function fillLogin(page, key) {
  const { code, mobile, password } = loginData(key)
  const form = page.locator('.rs-login')
  await form.waitFor()
  const staff = form.getByLabel('Staff code', { exact: true })
  if (code) {
    if (!(await staff.count())) await form.getByText('Use staff code').click()
    await staff.fill(code)
  } else {
    if (await staff.count()) await form.getByRole('button', { name: 'Guest sign-in', exact: true }).click()
    await form.getByLabel('Mobile number', { exact: true }).fill(mobile.replace(/^\+91/, ''))
    await form.getByLabel('Password', { exact: true }).fill(password)
  }
}
