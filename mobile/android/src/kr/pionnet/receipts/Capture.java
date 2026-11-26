package kr.pionnet.receipts;
import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

public class Capture extends ContentProvider {
    public boolean onCreate(){return true;}
    public String getType(Uri u){return "image/jpeg";}
    public ParcelFileDescriptor openFile(Uri u,String mode) throws FileNotFoundException {
        if(!"/capture.jpg".equals(u.getPath()))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(new File(getContext().getCacheDir(),"capture.jpg"),ParcelFileDescriptor.parseMode(mode));
    }
    public Cursor query(Uri u,String[] p,String s,String[] a,String o){
        if(p==null)p=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor c=new MatrixCursor(p);Object[] row=new Object[p.length];
        for(int i=0;i<p.length;i++){if(OpenableColumns.DISPLAY_NAME.equals(p[i]))row[i]="receipt.jpg";if(OpenableColumns.SIZE.equals(p[i]))row[i]=new File(getContext().getCacheDir(),"capture.jpg").length();}
        c.addRow(row);return c;
    }
    public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
}
