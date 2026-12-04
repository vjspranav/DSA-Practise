import { useState } from 'react'

// The account's picture, or its first letter when there is none or it does not load.
export default function Avatar({ user, className }) {
  const [bad, setBad] = useState(false)
  const letter = (user?.name || '?').trim().charAt(0).toUpperCase() || '?'
  return (
    <span className={className}>
      {user?.avatar && !bad
        ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} />
        : letter}
    </span>
  )
}
