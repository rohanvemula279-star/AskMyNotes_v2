from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import joblib
import os
import tempfile
from dotenv import load_dotenv

from langchain_community.document_loaders import PyPDFLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_groq import ChatGroq
from langchain_community.vectorstores import FAISS
try:
    from langchain.chains.combine_documents import create_stuff_documents_chain
    from langchain.chains import create_retrieval_chain
except ModuleNotFoundError:
    from langchain_classic.chains.combine_documents import create_stuff_documents_chain
    from langchain_classic.chains import create_retrieval_chain
from langchain_core.prompts import ChatPromptTemplate

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Load existing classifier model
model_path = os.path.join(os.path.dirname(__file__), "askmynotes_classifier.pkl")
try:
    model = joblib.load(model_path)
except Exception as e:
    print(f"Warning: Could not load classifier model: {e}")
    model = None

# Global state for RAG & Embeddings
vector_store = None
embeddings = None

def get_embeddings():
    global embeddings
    if embeddings is None:
        embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
    return embeddings

class QuestionRequest(BaseModel):
    question: str

@app.get("/")
def home():
    return {"message": "AskMyNotes RAG API Running"}

@app.post("/upload")
async def upload_pdf(file: UploadFile = File(...)):
    global vector_store
    
    if not file.filename or not file.filename.lower().endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")
        
    if not os.getenv("GROQ_API_KEY"):
        raise HTTPException(status_code=500, detail="GROQ_API_KEY environment variable not set. Please set it to use the RAG pipeline.")
    
    # Save uploaded file temporarily
    with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp_file:
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        tmp_file.write(content)
        tmp_path = tmp_file.name
        
    try:
        # Load and split the document
        loader = PyPDFLoader(tmp_path)
        documents = loader.load()
        
        if not documents:
            raise HTTPException(status_code=400, detail="Could not extract text from the PDF file.")
        
        text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
        chunks = text_splitter.split_documents(documents)
        
        if not chunks:
            raise HTTPException(status_code=400, detail="Could not extract text content from the PDF. The file may be scanned, image-only, or empty.")
        
        # Create vector store using HuggingFace embeddings
        emb = get_embeddings()
        vector_store = FAISS.from_documents(chunks, emb)
        
        return {"message": f"Successfully processed {file.filename} into {len(chunks)} chunks."}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process document: {str(e)}")
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

@app.post("/ask")
async def ask_question(data: QuestionRequest):
    global vector_store
    
    if not vector_store:
        raise HTTPException(status_code=400, detail="Please upload a PDF document first.")
        
    if not os.getenv("GROQ_API_KEY"):
        raise HTTPException(status_code=500, detail="GROQ_API_KEY environment variable not set.")
        
    question = data.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    
    # Get classifier prediction if model exists
    predicted_category = "General Inquiry"
    if model:
        try:
            pred = model.predict([question])[0]
            predicted_category = str(pred)
        except Exception:
            pass
            
    try:
        # Setup LLM and Prompt using Groq (llama-3.1-8b-instant)
        llm = ChatGroq(model_name="llama-3.1-8b-instant", temperature=0.3)
        
        prompt = ChatPromptTemplate.from_template("""
        Answer the following question based only on the provided context:
        
        <context>
        {context}
        </context>
        
        Question: {input}
        """)
        
        document_chain = create_stuff_documents_chain(llm, prompt)
        retriever = vector_store.as_retriever(search_kwargs={"k": 3})
        retrieval_chain = create_retrieval_chain(retriever, document_chain)
        
        response = retrieval_chain.invoke({"input": question})
        
        # Extract sources
        sources = []
        for doc in response.get("context", []):
            page = doc.metadata.get("page", 0) + 1 # 1-indexed
            snippet = doc.page_content[:180].replace('\n', ' ').strip()
            sources.append({"page": page, "content": snippet + "..." if len(doc.page_content) > 180 else snippet})
            
        return {
            "question": question,
            "predicted_category": predicted_category,
            "answer": response["answer"],
            "sources": sources
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error generating answer: {str(e)}")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
