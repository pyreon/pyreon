import { signal } from '@pyreon/reactivity'
import './like-button.css'

/** The first example of the guide "Style your app". Keep both files the same as the code on that page. */
export default function LikeButton() {
  const liked = signal(false)

  return (
    <button type="button" class={['like', liked() && 'like-on']} onClick={() => liked.set(!liked())}>
      {liked() ? 'Liked' : 'Like'}
    </button>
  )
}
