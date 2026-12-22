// SQL condition for "this community is not hidden". Read through to_jsonb so it
// also works on a database where the is_hidden column has not been added yet.
export const communityVisible = (alias) =>
  `COALESCE((to_jsonb(${alias})->>'is_hidden')::boolean,false)=false`;
