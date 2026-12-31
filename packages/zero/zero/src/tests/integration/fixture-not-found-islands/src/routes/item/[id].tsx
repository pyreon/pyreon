export default function Item(props: { params: { id: string } }) {
  return <main>Item {props.params.id}</main>
}
