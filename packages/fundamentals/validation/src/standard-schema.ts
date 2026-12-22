// ─── Standard Schema contract (https://standardschema.dev) ──────────────────
// The `~standard` interfaces zod ≥3.24, valibot ≥1, arktype ≥2, Effect Schema
// and `@pyreon/validate`'s `s` implement. This file is the ONE definition every
// @pyreon package uses: @pyreon/http, @pyreon/zero and @pyreon/zero-content
// import these types from `@pyreon/validation`, so none of them depends on a
// third-party types package.
//
// The spec is designed to be copied into the libraries that use it, and its
// compatibility comes from structural typing: these interfaces must stay
// structurally identical to Standard Schema v1, so a schema typed against the
// upstream `@standard-schema/spec` package is assignable to ours and back.
// `tests/standard-schema-spec-parity.types.test.ts` locks that against the
// upstream package (a devDependency for that test only).
//
// The StandardTypedV1 and StandardSchemaV1 declarations below are copied from
// Standard Schema v1 (https://github.com/standard-schema/standard-schema,
// @standard-schema/spec 1.1.0). Changes: the doc comments are edited, the
// declarations are exported, and StandardJSONSchemaV1 is left out; the types
// are unchanged. Its licence
// (also shipped in this package's THIRD-PARTY-NOTICES.md):
//
// MIT License
//
// Copyright (c) 2024 Colin McDonnell
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
//
// Types only: this file emits no runtime code.

/** The Standard Typed interface: the base every Standard spec extends. */
export interface StandardTypedV1<Input = unknown, Output = Input> {
  /** The Standard properties. */
  readonly '~standard': StandardTypedV1.Props<Input, Output>
}

export declare namespace StandardTypedV1 {
  /** The Standard Typed properties. */
  interface Props<Input = unknown, Output = Input> {
    /** The version number of the standard. */
    readonly version: 1
    /** The vendor name of the schema library. */
    readonly vendor: string
    /** Inferred types associated with the schema. */
    readonly types?: Types<Input, Output> | undefined
  }

  /** The input and output types of a schema. */
  interface Types<Input = unknown, Output = Input> {
    /** The input type of the schema. */
    readonly input: Input
    /** The output type of the schema. */
    readonly output: Output
  }

  /** The input type of a Standard Typed value. */
  type InferInput<Schema extends StandardTypedV1> = NonNullable<Schema['~standard']['types']>['input']

  /** The output type of a Standard Typed value. */
  type InferOutput<Schema extends StandardTypedV1> = NonNullable<Schema['~standard']['types']>['output']
}

/** The Standard Schema interface: a Standard Typed value that can validate. */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  /** The Standard Schema properties. */
  readonly '~standard': StandardSchemaV1.Props<Input, Output>
}

export declare namespace StandardSchemaV1 {
  /** The Standard Schema properties. */
  interface Props<Input = unknown, Output = Input> extends StandardTypedV1.Props<Input, Output> {
    /** Validates an unknown value. */
    readonly validate: (
      value: unknown,
      options?: StandardSchemaV1.Options | undefined,
    ) => Result<Output> | Promise<Result<Output>>
  }

  /** The result of `validate`. */
  type Result<Output> = SuccessResult<Output> | FailureResult

  /** The result when validation succeeds. */
  interface SuccessResult<Output> {
    /** The typed output value. */
    readonly value: Output
    /** A falsy `issues` means success. */
    readonly issues?: undefined
  }

  /** Options passed to `validate`. */
  interface Options {
    /** Vendor-specific parameters. */
    readonly libraryOptions?: Record<string, unknown> | undefined
  }

  /** The result when validation fails. */
  interface FailureResult {
    /** The issues found. */
    readonly issues: ReadonlyArray<Issue>
  }

  /** One validation issue. */
  interface Issue {
    /** The error message. */
    readonly message: string
    /** The path of the issue, if any. */
    readonly path?: ReadonlyArray<PropertyKey | PathSegment> | undefined
  }

  /** One segment of an issue path. */
  interface PathSegment {
    /** The key of this segment. */
    readonly key: PropertyKey
  }

  /** The input and output types of a schema. */
  interface Types<Input = unknown, Output = Input> extends StandardTypedV1.Types<Input, Output> {}

  /** The input type of a Standard Schema. */
  type InferInput<Schema extends StandardTypedV1> = StandardTypedV1.InferInput<Schema>

  /** The output type of a Standard Schema. */
  type InferOutput<Schema extends StandardTypedV1> = StandardTypedV1.InferOutput<Schema>
}
