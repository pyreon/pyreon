/** Type-only fixture, checked by `tsc --noEmit`: a layer of the grid takes a tag name or a component. */
import type { VNodeChild } from '@pyreon/core'
import { Col, Container, Row } from '..'

const Card = (props: { children?: VNodeChild }): VNodeChild => <article>{props.children}</article>

export const tags = (
  <Container component="main" rowComponent="ul" colComponent="li">
    <Row component="section" colComponent={Card}>
      <Col component="article">text</Col>
      <Col component={Card}>text</Col>
    </Row>
  </Container>
)

// @ts-expect-error not a tag
export const wrongTag = <Container component="mainn">text</Container>
// @ts-expect-error neither a tag nor a component
export const wrongValue = <Row component={5}>text</Row>
