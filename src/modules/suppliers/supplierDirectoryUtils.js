export const normalizeSupplierDirectoryPage = (payload, expectedPage = 0) => {
  const data = payload?.data ?? payload;
  const pageInfo = data?.page && typeof data.page === 'object' ? data.page : data;
  const suppliers = Array.isArray(data?.content)
    ? data.content
    : Array.isArray(pageInfo?.content)
      ? pageInfo.content
      : null;
  const page = Number(pageInfo?.number ?? pageInfo?.page ?? expectedPage);
  const totalPages = Number(pageInfo?.totalPages ?? 0);
  const totalElements = Number(pageInfo?.totalElements ?? suppliers?.length ?? 0);

  if (
    !Array.isArray(suppliers)
    || !Number.isInteger(page)
    || page < 0
    || !Number.isInteger(totalPages)
    || totalPages < 0
    || !Number.isInteger(totalElements)
    || totalElements < 0
  ) {
    throw new Error('Supplier list returned invalid pagination data.');
  }

  return {
    suppliers,
    page,
    totalPages: Math.max(1, totalPages),
    totalElements,
  };
};
