// The mark: a slide in its mount, with the dot that says which way up it goes.
export function Mark() {
  return (
    <svg class="mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
      <path fill="currentColor" fill-rule="evenodd" d="M3 0h26a3 3 0 0 1 3 3v26a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3ZM13 4a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z" />
      <circle cx="5.500" cy="25" r="3.400" fill="#e5402b" />
    </svg>
  )
}
